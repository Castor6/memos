import { create } from "@bufbuild/protobuf";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { locate, nearbyPlaces, reversePlace, searchPlaces, useMapMode } from "@/components/map/services";
import type { MapPoint, PlaceResult } from "@/components/map/types";
import { useDebouncedEffect } from "@/hooks/useDebouncedEffect";
import { useMapConfig } from "@/hooks/useMapConfig";
import { type Location, LocationSchema } from "@/types/proto/api/v1/memo_service_pb";

export const toPoint = (location: Location): MapPoint => ({ lat: location.latitude, lng: location.longitude });

const toLocation = (point: MapPoint, result?: PlaceResult): Location =>
  create(LocationSchema, {
    latitude: point.lat,
    longitude: point.lng,
    placeholder: result?.name,
    city: result?.city,
    country: result?.country,
  });

const searchOptions = { retry: false, staleTime: 300_000, refetchOnWindowFocus: false, gcTime: 300_000 };

export function usePlaceSelection(initial?: Location) {
  const [mode, setMode] = useMapMode();
  const config = useMapConfig();
  const keys = config.isError ? undefined : config.data;
  const ready = !config.isError && !config.isLoading;
  const services = [Boolean(keys?.amapJsKey), Boolean(keys?.geoapifyApiKey)];
  const [current, setCurrent] = useState<MapPoint>();
  const [locating, setLocating] = useState(false);
  const [failure, setFailure] = useState("");
  const [selection, setSelection] = useState<Location | MapPoint | undefined>(initial);
  const [nearby, setNearby] = useState<MapPoint>();
  const [history, setHistory] = useState(false);
  const [city, setCity] = useState<string>();
  const [query, setQuery] = useState("");
  const [keyword, setKeyword] = useState("");
  const [composing, setComposing] = useState(false);
  const term = query.trim();
  const pin = selection && "lat" in selection ? selection : undefined;
  const [settledPin, setSettledPin] = useState<MapPoint>();
  useDebouncedEffect(() => setSettledPin(pin), 350, [pin]);
  // Enter and the timer commit the same query key, so neither repeats an existing request.
  const submitSearch = () => {
    if (!composing && !history) setKeyword(term);
  };
  useDebouncedEffect(submitSearch, 450, [term, composing, history]);

  const reverse = useQuery({
    ...searchOptions,
    queryKey: ["place-reverse", services, mode, settledPin],
    queryFn: ({ signal }) => reversePlace(keys, settledPin!, mode, signal),
    enabled: ready && Boolean(settledPin && settledPin === pin),
  });
  // Keep a resolved name when the user switches providers or edits the selection.
  useEffect(() => {
    if (pin && pin === settledPin && reverse.data) {
      setSelection((previous) => (previous === pin ? toLocation(pin, reverse.data) : previous));
    }
  }, [pin, settledPin, reverse.data]);
  const selected = useMemo(() => selection && ("lat" in selection ? toLocation(selection) : selection), [selection]);
  const scope = city ?? selected?.city ?? "";
  const results = useQuery<PlaceResult[]>({
    ...searchOptions,
    queryKey: ["place-search", services, mode, keyword, scope],
    queryFn: ({ signal }) => searchPlaces(keys, keyword, scope, mode, signal),
    enabled: ready && !history && !composing && Boolean(keyword) && term === keyword,
  });
  const surroundings = useQuery<PlaceResult[]>({
    ...searchOptions,
    queryKey: ["place-nearby", services, mode, nearby],
    queryFn: ({ signal }) => nearbyPlaces(keys, nearby!, mode, signal),
    enabled: ready && !history && !term && !!nearby && (!pin || pin === settledPin),
  });

  // A delayed GPS response may update the blue dot, but never replace a manual choice.
  const acceptFix = useRef(false);
  const choosePoint = useCallback((point: MapPoint) => {
    acceptFix.current = false;
    setHistory(false);
    setSelection(point);
    setNearby(point);
    setCity(undefined);
    setQuery("");
  }, []);
  const getPosition = useCallback(async () => {
    acceptFix.current = true;
    setLocating(true);
    setFailure("");
    try {
      const point = await locate();
      setCurrent(point);
      if (acceptFix.current) choosePoint(point);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "无法定位，可搜索或在地图上选点");
    } finally {
      setLocating(false);
    }
  }, [choosePoint]);
  const requested = useRef(false);
  useEffect(() => {
    if (!initial && !requested.current) {
      requested.current = true;
      void getPosition();
    }
  }, [initial, getPosition]);

  const choose = (location: Location) => {
    acceptFix.current = false;
    setSelection(location);
    setQuery("");
  };
  const chooseResult = (result: PlaceResult) => {
    setCity(scope);
    const location = toLocation(result, result);
    if (term) setNearby(toPoint(location));
    choose(location);
  };
  const changeTab = (useHistory: boolean) => {
    acceptFix.current = false;
    setHistory(useHistory);
    setQuery("");
    if (!useHistory && selected) setNearby(toPoint(selected));
  };
  const stopAutoSelection = () => {
    acceptFix.current = false;
  };
  return {
    mode,
    setMode,
    current,
    locating,
    failure,
    getPosition,
    selected,
    choose,
    choosePoint,
    chooseResult,
    history,
    changeTab,
    query,
    setQuery,
    composing,
    setComposing,
    submitSearch,
    scope,
    setCity,
    stopAutoSelection,
    retryConfig: config.isError ? config.refetch : undefined,
    searching: Boolean(term),
    pending: config.isLoading || (term ? term !== keyword : pin && pin !== settledPin),
    list: term ? results : surroundings,
    reverseError: pin && pin === settledPin ? reverse.error : null,
  };
}
