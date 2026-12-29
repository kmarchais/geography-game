import data from './cities.json' with { type: 'json' }
import type { Coordinate } from './geography'

export interface City {
  id: string; rank: number; name: string; nameFr: string; sourceName: string
  country: string; countryFr: string; population: number; center: Coordinate
}
export const CITIES = data as City[]
export const CITY_RULES = 5
export const CITY_MAX_POINTS = 5000
export const CITY_TOTAL_POINTS = CITIES.length * CITY_MAX_POINTS
export const CITY_QUERY = '?rules=5&mode=cities'
export function validCoordinate(value: unknown): value is Coordinate {
  return Array.isArray(value) && value.length === 2 && value.every(Number.isFinite) && Math.abs(value[0]) <= 180 && Math.abs(value[1]) <= 90
}
export function cityDistance(a: Coordinate, b: Coordinate): number {
  const rad = Math.PI / 180, lat = (b[1] - a[1]) * rad, lon = (b[0] - a[0]) * rad
  const h = Math.sin(lat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(lon / 2) ** 2
  return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))))
}
export function cityPoints(distanceKm: number): number {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) {throw new Error('Invalid distance')}
  return distanceKm <= 25 ? CITY_MAX_POINTS : Math.round(CITY_MAX_POINTS * Math.exp(-(distanceKm - 25) / 1500))
}
export interface CityAnswer { id: string; guess: Coordinate | null; distanceKm: number | null; points: number }
export function answerCity(city: City, guess: Coordinate | null): CityAnswer {
  if (guess !== null && !validCoordinate(guess)) {throw new Error('Invalid city guess')}
  const distanceKm = guess === null ? null : cityDistance(guess, city.center)
  return { id: city.id, guess, distanceKm, points: distanceKm === null ? 0 : cityPoints(distanceKm) }
}
export function cityDeck(order?: string[]): City[] {
  if (order) {
    if (order.length !== CITIES.length || new Set(order).size !== CITIES.length || order.some(id => !CITIES.some(c => c.id === id))) {throw new Error('Invalid city deck')}
    return order.map(id => CITIES.find(c => c.id === id)!)
  }
  const deck = [...CITIES]
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[deck[i], deck[j]] = [deck[j]!, deck[i]!]
  }
  return deck
}
export interface CityScore { id: string; name: string; score: number; total: number; timeMs: number; finishedAt?: number }
export function cityScoreKey(userId?: string): string {return `atlas-cities-v5${userId ? ':' + userId : ''}`}
export function validCityScores(value: unknown): CityScore[] {
  if (!Array.isArray(value) || value.length > 1000) {return []}
  return value.filter((v): v is CityScore => !!v && typeof v.id === 'string' && typeof v.name === 'string' && v.name.length <= 24 && v.total === 40 && Number.isSafeInteger(v.score) && v.score >= 0 && v.score <= CITY_TOTAL_POINTS && Number.isSafeInteger(v.timeMs) && v.timeMs >= 0 && v.timeMs <= 86400000)
    .sort((a, b) => b.score - a.score || a.timeMs - b.timeMs || a.id.localeCompare(b.id))
}
