import { describe, expect, it } from "vitest";

import { cameraCenteredOn } from "./camera";

// Холст 1000×600 при масштабе 2.
const camera = { zoom: 2, width: 1000, height: 600 };

describe("cameraCenteredOn", () => {
  it("ставит точку в середину холста", () => {
    // Середина экрана (500, 300) в пикселях — это (250, 150) в единицах доски.
    expect(cameraCenteredOn(camera, { x: 400, y: 300 })).toEqual({
      x: 150,
      y: 150,
    });
  });

  it("сдвигает середину вправо от панели, которая закрывает холст слева", () => {
    // Видимая часть от 336 до 1000 пикселей, её середина 668: 334 единицы доски.
    expect(cameraCenteredOn(camera, { x: 400, y: 300 }, 336)).toEqual({
      x: 66,
      y: 150,
    });
  });

  it("на узком холсте ставит точку в середину того, что осталось справа от панели", () => {
    // Видимая часть от 800 до 1000 пикселей, середина 900: 450 единиц доски.
    expect(cameraCenteredOn(camera, { x: 400, y: 300 }, 800)).toEqual({
      x: -50,
      y: 150,
    });
  });
});
