<template>
  <main class="orbit-workspace city-workspace">
    <aside
      v-if="!native"
      class="ranking-sidebar"
      :aria-label="t('sharedRanking')"
    >
      <div class="challenge-heading">
        <h1>{{ t('cities') }}</h1>
      </div>
      <section class="ranking-panel">
        <div class="ranking-heading">
          <h2>{{ t('sharedRanking') }}</h2><button
            class="quiet-button"
            :aria-label="t('refreshRanking')"
            @click="refreshRanking"
          >
            ↻
          </button>
        </div>
        <table v-if="rankings.length">
          <thead><tr><th>{{ t('player') }}</th><th>{{ t('points') }}</th></tr></thead><tbody>
            <tr
              v-for="row in rankings"
              :key="row.id"
            >
              <td>{{ row.name }}</td><td>{{ formatPoints(row.score) }}</td>
            </tr>
          </tbody>
        </table>
        <p
          v-else
          class="muted small"
        >
          {{ t(rankingFailed ? 'tryWhenConnected' : 'noScores') }}
        </p>
      </section>
    </aside>
    <section
      class="planet-panel"
      :aria-label="t('earth')"
    >
      <div class="planet-stage">
        <EarthGlobe
          v-if="countries.length"
          :key="globeKey"
          ref="globe"
          :countries="countries"
          :borders="true"
          :paint-found="false"
          :markers="false"
          :answers="[]"
          :point-picking="true"
          :pins="pins"
          :disabled="phase !== 'playing' || starting"
          @point="placePin"
          @ready="ready = true"
          @error="error = $event"
        />
        <div
          v-if="error"
          class="planet-loading"
          role="alert"
        >
          <p>{{ t(error) }}</p><button
            class="secondary-button"
            @click="retryGlobe"
          >
            {{ t('retry') }}
          </button>
        </div>
      </div>
    </section>
    <div
      class="mission-panel"
      :class="{ 'is-playing': phase === 'playing' || phase === 'reveal' || phase === 'explore' }"
    >
      <section
        v-if="phase === 'home'"
        class="start-card"
      >
        <button
          class="quiet-button selected-mode"
          @click="emit('modes')"
        >
          {{ t('cities') }}
        </button>
        <button
          class="primary-button play-button"
          :disabled="!ready || starting || !!error || authBusy"
          :aria-busy="starting"
          @click="start"
        >
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
          ><path
            fill="currentColor"
            d="M9 5v14l11-7z"
          /></svg><span>{{ t(starting ? 'starting' : 'play') }}</span>
        </button>
        <button
          class="secondary-button explore-start-button"
          :disabled="!ready || starting || !!error || authBusy"
          @click="explore"
        >
          {{ t('explore') }}
        </button>
      </section>
      <section
        v-else-if="phase === 'explore'"
        class="mission-card city-card"
      >
        <h1>{{ t('explore') }}</h1>
        <label for="explore-city">{{ t('cityList') }}</label>
        <select
          id="explore-city"
          v-model="exploreId"
          @change="focusExplore"
        >
          <option
            v-for="city in CITIES"
            :key="city.id"
            :value="city.id"
          >
            {{ cityName(city) }} · {{ cityCountry(city) }}
          </option>
        </select>
        <p class="muted small">
          {{ t('cityPopulation', { population: formatPoints(exploredCity.population) }) }}
        </p>
        <button
          class="quiet-button"
          @click="home"
        >
          {{ t('backToStart') }}
        </button>
      </section>
      <section
        v-else-if="phase === 'playing' || phase === 'reveal'"
        class="mission-card city-card"
        aria-labelledby="city-target"
      >
        <div class="mission-topline">
          <span>{{ t('find') }}</span><span data-testid="city-progress">{{ answers.length + (phase === 'playing' ? 1 : 0) }} / 40</span>
        </div>
        <h1 id="city-target">
          {{ cityName(target) }}
        </h1>
        <p class="muted city-country">
          {{ cityCountry(target) }}
        </p>
        <template v-if="phase === 'playing'">
          <p class="small">
            {{ t('cityPinHelp') }}
          </p>
          <p
            class="small"
            role="status"
          >
            {{ guess ? t('cityPinPlaced') : t('cityPinPrompt') }}
          </p>
          <button
            class="primary-button"
            :disabled="!guess"
            @click="confirm(guess)"
          >
            {{ t('confirmPin') }}
          </button>
          <button
            class="quiet-button"
            @click="confirm(null)"
          >
            {{ t('skip') }}
          </button>
        </template>
        <template v-else>
          <p
            class="city-distance"
            data-testid="city-distance"
          >
            {{ lastAnswer?.distanceKm === null ? t('skipped') : t('cityDistance', { distance: formatPoints(Math.round(lastAnswer!.distanceKm!)) }) }}
          </p>
          <p>{{ t('cityRoundPoints', { points: formatPoints(lastAnswer!.points) }) }}</p>
          <p class="muted small">
            {{ t('cityPinLegend') }}
          </p>
          <button
            class="primary-button"
            @click="next"
          >
            {{ t(answers.length === 40 ? 'citySeeResults' : 'cityNext') }}
          </button>
        </template>
        <p class="muted small city-total">
          {{ t('cityTotal', { points: formatPoints(score), total: formatPoints(CITY_TOTAL_POINTS) }) }}
        </p>
      </section>
      <section
        v-else
        class="mission-card result-card city-card"
        aria-labelledby="city-result"
      >
        <h1 id="city-result">
          {{ t('yourScore') }}
        </h1>
        <p class="city-result-points">
          {{ formatPoints(score) }} / {{ formatPoints(CITY_TOTAL_POINTS) }}
        </p>
        <p class="muted small">
          {{ t('cityCompleted') }}
        </p>
        <div id="city-result-google-entry" />
        <label for="city-player-name">{{ t('name') }}</label>
        <input
          id="city-player-name"
          v-model="playerName"
          maxlength="24"
          autocomplete="nickname"
        >
        <button
          class="primary-button"
          :disabled="saving || !uploadsSettled || authBusy"
          @click="save"
        >
          {{ t(saving ? 'savingScore' : 'saveScore') }}
        </button>
        <button
          class="quiet-button"
          :disabled="saving"
          @click="home"
        >
          {{ t('backToStart') }}
        </button>
      </section>
      <p
        v-if="offline && phase !== 'home'"
        class="service-note"
        role="status"
      >
        {{ t('cityLocalOnly') }}
      </p>
      <p
        v-if="localSaveFailed"
        class="service-note"
        role="alert"
      >
        {{ t('localRunSaveFailed') }}
      </p>
      <p
        v-if="saveError"
        class="service-note"
        role="alert"
      >
        {{ t(saveError) }}
      </p>
    </div>
    <dialog
      ref="stopDialog"
      class="orbit-dialog"
      :aria-label="t('stopDialog')"
    >
      <h2>{{ t('stopConfirm') }}</h2><p>{{ t('stopNotice') }}</p><div class="dialog-actions">
        <button
          class="secondary-button"
          autofocus
          @click="stopDialog?.close()"
        >
          {{ t('continue') }}
        </button><button
          class="primary-button"
          @click="home"
        >
          {{ t('stopRun') }}
        </button>
      </div>
    </dialog>
    <dialog
      ref="scoresDialog"
      class="orbit-dialog"
      :aria-label="t('scores')"
    >
      <form method="dialog">
        <button
          class="dialog-close"
          :aria-label="t('close')"
        >
          ×
        </button>
      </form>
      <h2>{{ t('cities') }} · {{ t('scores') }}</h2>
      <div class="dialog-actions">
        <button
          class="secondary-button"
          :aria-pressed="!personal"
          @click="personal = false; loadScores()"
        >
          {{ t('sharedRanking') }}
        </button><button
          class="secondary-button"
          :aria-pressed="personal"
          @click="personal = true; loadScores()"
        >
          {{ t('personalScores') }}
        </button>
      </div>
      <p
        v-if="scoresFailed"
        role="status"
      >
        {{ t('tryWhenConnected') }}
      </p>
      <p
        v-if="!scoreRows.length && !scoresFailed"
        class="muted"
      >
        {{ t('noScores') }}
      </p>
      <table
        v-if="scoreRows.length"
        class="city-scores"
      >
        <thead>
          <tr>
            <th>{{ t('player') }}</th><th>{{ t('points') }}</th><th v-if="personal">
              {{ t('finishDate') }}
            </th>
          </tr>
        </thead><tbody>
          <tr
            v-for="row in scoreRows"
            :key="row.id"
          >
            <td>{{ row.name || t('unknownValue') }}</td><td>{{ formatPoints(row.score) }}</td><td v-if="personal">
              {{ formatFinishedAt(row.finishedAt) }}
            </td>
          </tr>
        </tbody>
      </table>
    </dialog>
  </main>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import EarthGlobe from './EarthGlobe.vue'
import type { Country, Coordinate } from '@/globe/geography'
import { CITIES, CITY_QUERY, CITY_TOTAL_POINTS, answerCity, cityDeck, cityScoreKey, validCityScores, type City, type CityAnswer, type CityScore } from '@/globe/cities'
import { account, refreshAccount } from '@/globe/auth'
import { isGuestId } from '@/globe/game'
import { rankingRequest, runSource } from '@/globe/ranking'
import { t, language, formatPoints, formatFinishedAt, type MessageKey } from '@/globe/i18n'

defineProps<{ countries: Country[]; native: boolean; authBusy: boolean }>()
const emit = defineEmits<{ active: [value: boolean]; complete: [value: boolean]; busy: [value: boolean]; modes: [] }>()
const globe = ref<InstanceType<typeof EarthGlobe>>(), stopDialog = ref<HTMLDialogElement>(), scoresDialog = ref<HTMLDialogElement>()
const phase = ref<'home' | 'playing' | 'reveal' | 'complete' | 'explore'>('home')
const ready = ref(false), error = ref<MessageKey | ''>(''), globeKey = ref(0), starting = ref(false), saving = ref(false), offline = ref(false), uploadsSettled = ref(true)
const localSaveFailed = ref(false), saveError = ref<MessageKey | ''>('')
const deck = shallowRef<City[]>([]), answers = shallowRef<CityAnswer[]>([]), guess = ref<Coordinate | null>(null)
const target = computed(() => deck.value[answers.value.length - (phase.value === 'reveal' ? 1 : 0)]!)
const lastAnswer = computed(() => answers.value.at(-1))
const score = computed(() => answers.value.reduce((sum, a) => sum + a.points, 0))
const playerName = ref(''), rankings = ref<CityScore[]>([]), rankingFailed = ref(false), scoreRows = ref<CityScore[]>([]), scoresFailed = ref(false), personal = ref(false)
const exploreId = ref(CITIES[0]!.id), exploredCity = computed(() => CITIES.find(c => c.id === exploreId.value)!)
const cityName = (city: City) => language.value === 'fr' ? city.nameFr : city.name
const cityCountry = (city: City) => language.value === 'fr' ? city.countryFr : city.country
const pins = computed(() => phase.value === 'explore' ? [{coordinate: exploredCity.value.center, color: '#e9c58c'}] : phase.value === 'reveal' ? [...(lastAnswer.value?.guess ? [{coordinate: lastAnswer.value.guess, color: '#99edc5'}] : []), {coordinate: target.value.center, color: '#e9c58c'}] : guess.value ? [{coordinate: guess.value, color: '#99edc5'}] : [])
let generation = 0, startedAt = 0, runId: string | undefined, claimToken: string | undefined, localKey = '', finishedAt = 0, elapsedMs = 0, runLocalId = '', pausedAt = 0
let publicationPlayerId: string = crypto.randomUUID()
let upload: Promise<void> = Promise.resolve(), mounted = true
watch(phase, value => {emit('active', value === 'playing' || value === 'reveal'); emit('complete', value === 'complete')}, {flush: 'sync'})
watch([starting, saving], values => emit('busy', values.some(Boolean)), {flush: 'sync'})
watch(() => account.value?.id, () => {if (phase.value === 'complete' && account.value) {playerName.value = account.value.name} void refreshRanking()})
function readLocal(): CityScore[] {try {return validCityScores(JSON.parse(localStorage.getItem(cityScoreKey(account.value?.id)) || '[]'))} catch {return []}}
async function refreshRanking() {
  try {const rows = await rankingRequest<unknown>('/leaderboard' + CITY_QUERY); if (mounted) {rankings.value = validCityScores(rows); rankingFailed.value = false}}
  catch {if (mounted) {rankingFailed.value = true}}
}
async function loadScores() {
  scoresFailed.value = false; scoreRows.value = []
  if (personal.value && !account.value) {scoreRows.value = readLocal(); return}
  try {scoreRows.value = validCityScores(await rankingRequest((personal.value ? '/scores/me' : '/leaderboard') + CITY_QUERY))}
  catch {if (personal.value) {scoreRows.value = readLocal()} scoresFailed.value = true}
}
function openScores() {scoresDialog.value?.showModal(); void loadScores()}
function openStop() {globe.value?.cancelInput(); stopDialog.value?.showModal()}
function retryGlobe() {ready.value = false; error.value = ''; globeKey.value++}
function placePin(coordinate: Coordinate, deferredMs = 0) {if (phase.value === 'playing') {startedAt += deferredMs; guess.value = coordinate}}
async function start() {
  if (!ready.value || starting.value) {return}
  const current = ++generation
  starting.value = true; offline.value = false; localSaveFailed.value = false; saveError.value = ''; answers.value = []; guess.value = null; runId = undefined; claimToken = undefined; elapsedMs = 0; finishedAt = 0
  runLocalId = crypto.randomUUID(); localKey = cityScoreKey(account.value?.id); upload = Promise.resolve(); uploadsSettled.value = true
  playerName.value = account.value?.name || ''
  try {const saved = localStorage.getItem('atlas-player-id'); publicationPlayerId = isGuestId(saved) ? saved : crypto.randomUUID()} catch {publicationPlayerId = crypto.randomUUID()}
  let cities = cityDeck()
  try {
    const result = await rankingRequest<{id: string; deck: string[]; claimToken?: string}>('/runs' + CITY_QUERY, {source: runSource(), build: import.meta.env.VITE_ATLAS_BUILD || 'dev'})
    cities = cityDeck(result.deck)
    if (!mounted || current !== generation) {return}
    runId = result.id; claimToken = result.claimToken
  } catch {if (current === generation) {offline.value = true}}
  if (!mounted || current !== generation) {return}
  deck.value = cities; starting.value = false; startedAt = Date.now(); phase.value = 'playing'; globe.value?.reset()
}
function confirm(coordinate: Coordinate | null) {
  if (phase.value !== 'playing') {return}
  globe.value?.cancelInput()
  const index = answers.value.length, answer = answerCity(target.value, coordinate), current = generation, id = runId
  elapsedMs = Math.min(86400000, Math.max(elapsedMs, Date.now() - startedAt)); pausedAt = Date.now()
  answers.value = [...answers.value, answer]; phase.value = 'reveal'
  const expectedScore = score.value, answerTime = elapsedMs
  if (id) {
    uploadsSettled.value = false
    upload = upload.then(async () => {
      if (offline.value || current !== generation) {return}
      const result = await rankingRequest<{score: number; complete: boolean; total: number; answer: CityAnswer}>(`/runs/${id}/answers`, {index, guess: coordinate, elapsedMs: answerTime}, 2)
      if (result.score !== expectedScore || result.total !== 40 || result.complete !== (index === 39) || result.answer.points !== answer.points || result.answer.distanceKm !== answer.distanceKm) {throw new Error('City score mismatch')}
    }).catch(() => {if (mounted && current === generation) {offline.value = true}})
  }
  globe.value?.focus(target.value.center, 2.2)
}
function next() {
  if (phase.value !== 'reveal') {return}
  startedAt += Date.now() - pausedAt; guess.value = null
  if (answers.value.length === 40) {
    finishedAt = Date.now(); phase.value = 'complete'; globe.value?.reset()
    persistLocal(playerName.value)
    const current = generation
    void upload.then(() => {if (mounted && current === generation) {uploadsSettled.value = true}})
  } else {phase.value = 'playing'; globe.value?.reset()}
}
function persistLocal(name: string): boolean {
  try {
    const rows = validCityScores(JSON.parse(localStorage.getItem(localKey) || '[]')).filter(row => row.id !== runLocalId)
    rows.push({id: runLocalId, name, score: score.value, total: 40, timeMs: elapsedMs, finishedAt})
    localStorage.setItem(localKey, JSON.stringify(validCityScores(rows).slice(0, 100)))
    localSaveFailed.value = false; return true
  } catch {localSaveFailed.value = true; return false}
}
async function save() {
  if (saving.value || !uploadsSettled.value) {return}
  const name = playerName.value.normalize('NFKC').trim()
  if (name && !/^[\p{L}\p{N} ._'’-]{1,24}$/u.test(name)) {saveError.value = 'invalidName'; return}
  saving.value = true; saveError.value = ''
  try {
    if (runId && !offline.value && name) {
      if (account.value) {
        if (account.value.name !== name) {await rankingRequest('/auth/profile', {name, avatar: account.value.avatar || 'google'}); await refreshAccount(); if (account.value?.name !== name) {throw new Error('Profile not confirmed')}}
        await rankingRequest(`/runs/${runId}/claim`, {claimToken}, 2)
      } else {await rankingRequest(`/runs/${runId}/publish`, {claimToken, playerId: publicationPlayerId, name}, 2)}
    }
    if (!persistLocal(name) && offline.value) {return}
    home(); void refreshRanking()
  } catch {saveError.value = 'publishFailed'}
  finally {saving.value = false}
}
function home() {
  const id = runId, token = claimToken, stopped = phase.value === 'playing' || phase.value === 'reveal', pending = upload
  generation++; phase.value = 'home'; starting.value = false; guess.value = null; stopDialog.value?.close(); globe.value?.reset(); saveError.value = ''
  if (id && stopped && answers.value.length < 40) {void pending.then(() => rankingRequest(`/runs/${id}/recording`, {claimToken: token, status: 'stopped', networkIssues: []})).catch(() => {})}
}
function explore() {phase.value = 'explore'; focusExplore()}
function focusExplore() {globe.value?.focus(exploredCity.value.center, 2.2)}
onMounted(() => {void refreshRanking()})
onBeforeUnmount(() => {mounted = false; generation++; emit('active', false); emit('complete', false); emit('busy', false)})
defineExpose({openStop, openScores, refreshRanking, cancelInput: () => globe.value?.cancelInput()})
</script>

<style scoped>
.city-card, .is-playing .city-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.city-card p { margin: 0; }
.city-country { margin-top: -5px !important; }
.city-card .city-total { margin-top: 4px; }
.city-card h1 { margin: 0; }

.city-distance, .city-result-points {
  color: var(--mint);
  font-size: 24px;
  font-variant-numeric: tabular-nums;
}

.city-card select, .city-card input {
  width: 100%;
  padding: 10px;
  background: #142128;
  color: #edf3f0;
  border: 1px solid var(--line);
  border-radius: 8px;
  font: inherit;
}

.city-scores {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

.city-scores td, .city-scores th {
  padding: 8px 4px;
  text-align: left;
  border-bottom: 1px solid var(--line);
}

.city-workspace .service-note {
  pointer-events: auto;
  padding: 10px;
  background: #142128;
  border-radius: 8px;
}
</style>
