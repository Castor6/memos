import { create } from "@bufbuild/protobuf";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { type Location, LocationSchema } from "@/types/proto/api/v1/memo_service_pb";

interface Props {
  location?: Location;
  onApply: (location: Location) => void;
  onCancel: () => void;
}

export function LocationDetails({ location, onApply, onCancel }: Props) {
  const [name, setName] = useState(location?.placeholder ?? "");
  const [city, setCity] = useState(location?.city ?? "");
  const [country, setCountry] = useState(location?.country ?? "");
  const [lat, setLat] = useState(location?.latitude.toString() ?? "");
  const [lng, setLng] = useState(location?.longitude.toString() ?? "");
  const latitude = Number(lat);
  const longitude = Number(lng);
  const valid = lat.trim() && lng.trim() && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;

  return (
    <form
      className="flex flex-col gap-3 px-4 pb-4 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid) return;
        onApply(
          create(LocationSchema, {
            placeholder: name.trim(),
            city: city.trim(),
            country: country.trim().toUpperCase(),
            latitude,
            longitude,
            placeId: location?.latitude === latitude && location.longitude === longitude ? location.placeId : "",
          }),
        );
      }}
    >
      <label className="grid gap-1">
        地点名称
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="例如，周末咖啡馆" />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1">
          城市
          <Input value={city} onChange={(e) => setCity(e.target.value)} />
        </label>
        <label className="grid gap-1">
          国家或地区代码
          <Input placeholder="CN、JP 等" pattern="[A-Za-z]{2}" maxLength={2} value={country} onChange={(e) => setCountry(e.target.value)} />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1">
          纬度（WGS84）
          <Input type="number" step="any" min="-90" max="90" value={lat} onChange={(e) => setLat(e.target.value)} />
        </label>
        <label className="grid gap-1">
          经度（WGS84）
          <Input type="number" step="any" min="-180" max="180" value={lng} onChange={(e) => setLng(e.target.value)} />
        </label>
      </div>
      <div className="flex justify-end gap-4">
        <button type="button" onClick={onCancel}>
          返回
        </button>
        <button type="submit" disabled={!valid} className="rounded-lg bg-emerald-600 px-4 py-2 text-white disabled:opacity-50">
          应用
        </button>
      </div>
    </form>
  );
}
