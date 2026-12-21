import { MapPinIcon, TrainFrontIcon } from "lucide-react";
import { describe, expect, it } from "vitest";
import { getPlaceTagIcon, placeTagIcons, searchPlaceTagIcons } from "@/components/Footprints/placeTagIcons";

const searchIds = (query: string) => searchPlaceTagIcons(query).map(([id]) => id);

describe("place tag icons", () => {
  it("preserves stored IDs and labels and uses the pin for unknown IDs", () => {
    const names = Object.fromEntries(placeTagIcons.map(([id, name]) => [id, name]));
    expect(names).toMatchObject({
      utensils: "餐具",
      mountain: "山峰",
      bed: "床",
      "shopping-bag": "购物袋",
      landmark: "建筑",
      camera: "相机",
      trees: "树林",
      leaf: "树叶",
      waves: "波浪",
      bike: "自行车",
      train: "火车",
      plane: "飞机",
      house: "房子",
      music: "音乐",
      coffee: "杯子",
      heart: "爱心",
      star: "星星",
      pin: "图钉",
    });
    expect(getPlaceTagIcon("train")).toBe(TrainFrontIcon);
    expect(getPlaceTagIcon("pin")).toBe(MapPinIcon);
    expect(getPlaceTagIcon("unknown-icon")).toBe(MapPinIcon);
    expect(getPlaceTagIcon("__proto__")).toBe(MapPinIcon);
  });

  it("offers distinct, searchable icons with server-compatible IDs across all place categories", () => {
    expect(placeTagIcons.length).toBeGreaterThanOrEqual(120);
    expect(new Set(placeTagIcons.map(([id]) => id)).size).toBe(placeTagIcons.length);
    expect(new Set(placeTagIcons.map(([, , icon]) => icon)).size).toBe(placeTagIcons.length);
    for (const [id, name, icon, category, keywords] of placeTagIcons) {
      expect(id).toMatch(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/);
      expect(icon).toBeDefined();
      expect(getPlaceTagIcon(id)).toBe(icon);
      for (const label of [name, category, keywords]) expect(label).toMatch(/\p{Script=Han}/u);
    }
    for (const category of ["餐饮", "自然", "交通", "购物", "娱乐", "旅游", "人文", "居住", "生活", "运动", "健康", "标记"]) {
      expect(searchPlaceTagIcons(category).some((entry) => entry[3] === category)).toBe(true);
    }
  });

  it("searches IDs, labels, synonyms and categories, combining whitespace-separated terms", () => {
    expect(searchPlaceTagIcons("  ")).toEqual(placeTagIcons);
    expect(searchIds(" SHOPPING-BAG ")).toEqual(["shopping-bag"]);
    expect(searchIds("山峰")).toContain("mountain");
    expect(searchIds("高铁")).toContain("train");
    expect(searchIds("餐饮 咖啡馆")).toEqual(["coffee"]);
    expect(searchIds("ktv")).toContain("mic-vocal");
    expect(searchIds("交通 咖啡馆")).toEqual([]);
    expect(searchIds("不存在的图标")).toEqual([]);
  });
});
