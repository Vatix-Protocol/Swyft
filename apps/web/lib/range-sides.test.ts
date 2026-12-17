import { describe, expect, it } from "vitest";
import { getRangeSides } from "./range-sides";

describe("getRangeSides", () => {
  it("returns both false when currentPrice is not a positive finite number", () => {
    expect(getRangeSides(0, 100, 200)).toEqual({ token0Only: false, token1Only: false });
    expect(getRangeSides(-1, 100, 200)).toEqual({ token0Only: false, token1Only: false });
    expect(getRangeSides(Number.NaN, 100, 200)).toEqual({ token0Only: false, token1Only: false });
    expect(getRangeSides(Number.POSITIVE_INFINITY, 100, 200)).toEqual({
      token0Only: false,
      token1Only: false,
    });
  });

  it("returns both false when the range is inverted or empty", () => {
    expect(getRangeSides(150, 200, 100)).toEqual({ token0Only: false, token1Only: false });
    expect(getRangeSides(150, 100, 100)).toEqual({ token0Only: false, token1Only: false });
  });

  it("returns token0Only when price is strictly below the lower bound", () => {
    expect(getRangeSides(99, 100, 200)).toEqual({ token0Only: true, token1Only: false });
  });

  it("returns token1Only when price is strictly above the upper bound", () => {
    expect(getRangeSides(201, 100, 200)).toEqual({ token0Only: false, token1Only: true });
  });

  it("returns both false when price is within range", () => {
    expect(getRangeSides(150, 100, 200)).toEqual({ token0Only: false, token1Only: false });
    expect(getRangeSides(100, 100, 200)).toEqual({ token0Only: false, token1Only: false });
    expect(getRangeSides(200, 100, 200)).toEqual({ token0Only: false, token1Only: false });
  });
});
