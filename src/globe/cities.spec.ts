import { describe, it, expect } from 'vitest'
import { CITIES, answerCity, cityDeck, cityDistance, cityPoints, validCoordinate, validCityScores } from './cities'

describe('city challenge', () => {
  it('freezes the UN top 40, including Hajipur, with valid target points', () => {
    expect(CITIES).toHaveLength(40)
    expect(new Set(CITIES.map(c => c.id)).size).toBe(40)
    expect(CITIES[0]!.name).toBe('Jakarta')
    expect(CITIES.at(-1)!.name).toBe('Bandung')
    expect(CITIES[33]!.name).toBe('Hajipur')
    CITIES.forEach((c, i) => {
      expect(c.rank).toBe(i + 1)
      expect(validCoordinate(c.center)).toBe(true)
      if (i) {expect(c.population).toBeLessThanOrEqual(CITIES[i - 1]!.population)}
    })
    expect(new Set(cityDeck().map(c => c.id))).toEqual(new Set(CITIES.map(c => c.id)))
    expect(() => cityDeck(Array(40).fill(CITIES[0]!.id))).toThrow()
  })
  it('measures surface distance across the antimeridian and near the poles', () => {
    expect(cityDistance([179, 0], [-179, 0])).toBeCloseTo(222.39, 1)
    expect(cityDistance([0, 90], [180, 90])).toBeCloseTo(0, 6)
    expect(cityDistance([0, 0], [180, 0])).toBeCloseTo(20015.11, 1)
    expect(cityDistance([2.3522, 48.8566], [-.1278, 51.5074])).toBeCloseTo(343.56, 1)
  })
  it('gives full points through 25 km, decreases with distance, and gives zero for skips', () => {
    expect(cityPoints(0)).toBe(5000)
    expect(cityPoints(25)).toBe(5000)
    expect(cityPoints(1525)).toBe(1839)
    expect(cityPoints(20015)).toBe(0)
    expect(answerCity(CITIES[0]!, CITIES[0]!.center).points).toBe(5000)
    expect(answerCity(CITIES[0]!, null)).toMatchObject({points: 0, distanceKm: null})
    expect(() => cityPoints(NaN)).toThrow()
    expect(() => answerCity(CITIES[0]!, [181, 0])).toThrow()
  })
  it('bounds and sorts city history independently of country scores', () => {
    const low = {id: 'a', name: '', score: 0, total: 40, timeMs: 10}
    const high = {...low, id: 'b', score: 200000}
    expect(validCityScores([low, high, {...high, score: 200001}, {...high, total: 195}])).toEqual([high, low])
  })
})
