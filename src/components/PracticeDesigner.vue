<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { z } from 'zod'
import capitals from '@/globe/agent/capitals.json'
import regions from '@/globe/regional-catalog.json'
import { mode, practiceCatalog, startPractice } from '@/globe/agent/practice'
import { account } from '@/globe/auth'
import { endpoint, rankingRequest } from '@/globe/ranking'
import { countryName, t, language, type MessageKey } from '@/globe/i18n'
import type { Country } from '@/globe/geography'
import type { RegionalCountry } from '@/globe/regions'
import EarthGlobe from './EarthGlobe.vue'

const props = defineProps<{ world: Country[] }>()
const emit = defineEmits<{ close: [] }>()
const catalog = practiceCatalog(props.world, regions.countries as Pick<RegionalCountry, 'id' | 'regions'>[])
const dialog = ref<HTMLDialogElement>()
const owner = account.value?.id
const storageKey = owner ? 'atlas-practice-v1:' + owner : 'atlas-practice-v1'
watch(() => account.value?.id, id => {if (id !== owner) {dialog.value?.close()}})
const broken = ref(false), offline = ref(false), shared = ref(false), showJson = ref(false)
async function share() {
  try {await navigator.clipboard.writeText(JSON.stringify(draft.value)); shared.value = true}
  catch {showJson.value = true}
}
const draft = shallowRef<z.infer<typeof mode>>()
const prompt = ref(''), pasted = ref(''), busy = ref(false), copied = ref(false), memory = ref(false)
const error = ref<MessageKey>()
const quota = ref({ enabled: false, remaining: 0 })
const manual = ref<HTMLTextAreaElement>()
const instructions = computed(() => [
  'Output only one JSON object matching this schema. Use the language of the request for the title.',
  JSON.stringify(z.toJSONSchema(mode)),
  'Use distinct prompt and answer fields. For globe use 0 choices, otherwise use 2-6. Use [] for all IDs in a region or uppercase ISO alpha-3 country IDs. Rounds and choices cannot exceed the pool size.',
  'Current draft: ' + JSON.stringify(draft.value ?? null),
  prompt.value.trim() || t('aiExample'),
].join('\n'))

function accept(value: unknown) {
  const game = mode.parse(value)
  startPractice(catalog, game)
  broken.value = shared.value = showJson.value = false
  draft.value = game
  copied.value = false
  dialog.value?.scrollTo(0, 0)
  error.value = undefined
  memory.value = false
  try {localStorage.setItem(storageKey, JSON.stringify(game))} catch {memory.value = true}
}
function clear() {
  broken.value = false
  draft.value = undefined
  copied.value = false
  error.value = undefined
  try {localStorage.removeItem(storageKey)} catch {memory.value = true}
}
function sample() {
  accept({ title: t('aiSample'), version: 1, stages: [{
    region: 'europe', ids: [], prompt: 'country', answer: 'capital', choices: 4, rounds: 10, points: 1, reviewMisses: true,
  }] })
}
async function copy() {
  try {await navigator.clipboard.writeText(instructions.value); copied.value = true}
  catch {manual.value?.select()}
}
function importGame() {
  try {
    accept(JSON.parse(pasted.value.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '')))
    pasted.value = ''
  } catch {error.value = 'aiInvalid'}
}
async function refresh() {
  try {quota.value = await rankingRequest('/practice'); offline.value = false} catch {offline.value = true}
}
onMounted(() => {
  dialog.value?.showModal()
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved) {accept(JSON.parse(saved))}
  } catch {broken.value = true; error.value = 'aiBroken'}
  void refresh()
})
async function generate() {
  if (busy.value || !quota.value.remaining || !prompt.value.trim()) {return}
  busy.value = true
  error.value = undefined
  try {
    const response = await fetch(endpoint + '/practice', {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: prompt.value, initial: draft.value }), signal: AbortSignal.timeout(70000),
    })
    if (!response.ok) {
      const reasons: Record<number, MessageKey> = {
        400: 'aiInvalid', 401: 'aiLogin', 422: 'aiDesign', 429: 'aiLimit',
        502: 'aiProvider', 503: 'aiOff', 504: 'aiTimeout',
      }
      error.value = reasons[response.status] ?? 'aiFail'
      return
    }
    accept((await response.json()).game)
    prompt.value = ''
  } catch {error.value = 'aiFail'}
  finally {await refresh(); busy.value = false}
}

type Run = ReturnType<typeof startPractice>
let run: Run
const state = shallowRef<ReturnType<Run['state']>>()
const question = computed(() => state.value?.question)
const feedback = ref(''), stopping = ref(false)
const flags = import.meta.env.BASE_URL + 'data/globe/flags/'
const fields = { country: 'country', capital: 'aiCapital', globe: 'aiGlobe', flag: 'aiFlag' } as const
const french = new Map(Object.values(capitals).map(c => [c.en, c.fr]))
function label(field: keyof typeof fields, value: string) {
  if (field === 'country' || field === 'globe') {return countryName(props.world.find(c => c.name === value || c.id === value))}
  return language.value === 'fr' ? french.get(value) ?? value : value
}
function play() {
  run = startPractice(catalog, draft.value)
  error.value = undefined
  advance()
}
function advance() {
  feedback.value = ''
  state.value = run.state()
  dialog.value?.scrollTo(0, 0)
}
function answer(id: string | null) {
  const q = question.value
  if (!q || feedback.value || stopping.value) {return}
  const result = run.submit(q.turn, id)
  const solution = q.answer === 'flag' ? label('country', result.solution) : label(q.answer, result.value)
  feedback.value = result.correct ? t('correct') + ' · ' + solution : t(id ? 'aiWrong' : 'aiSkip') + ' · ' + t('aiAnswer', {value: solution})
  state.value = { ...state.value!, score: run.state().score }
}
function edit() {
  state.value = undefined
  stopping.value = false
  feedback.value = ''
}
function close() {
  if (busy.value) {return}
  if (question.value) {stopping.value = !stopping.value; return}
  dialog.value?.close()
}
</script>

<template>
  <dialog
    ref="dialog"
    class="orbit-dialog creator"
    :aria-label="t('designer')"
    @cancel.prevent="close"
    @close="emit('close')"
  >
    <button
      class="dialog-close"
      :aria-label="t(question ? 'stop' : 'close')"
      :disabled="busy"
      @click="close"
    >
      ×
    </button>
    <div
      v-if="stopping"
      class="stack"
    >
      <h2>{{ t('stopConfirm') }}</h2>
      <button
        class="primary-button"
        @click="stopping = false"
      >
        {{ t('continue') }}
      </button>
      <button
        class="secondary-button"
        @click="edit"
      >
        {{ t('stop') }}
      </button>
    </div>
    <div
      v-else-if="state"
      class="stack"
    >
      <small>{{ t('aiPractice') }} · {{ t('aiScore', {score: state.score, total: state.possible}) }}</small>
      <template v-if="question">
        <small v-if="question.review">{{ t('aiReview') }}</small>
        <img
          v-if="question.prompt === 'flag'"
          :src="flags + question.value + '.svg'"
          :alt="t('aiFlag')"
        >
        <h2 v-else>
          {{ label(question.prompt, question.value) }}
        </h2>
        <span>{{ question.answer === 'globe' ? t('aiGlobe') : t('aiSelect', {field: t(fields[question.answer])}) }}</span>
        <div
          v-if="question.answer === 'globe'"
          class="map"
        >
          <EarthGlobe
            :countries="world"
            :borders="true"
            :markers="true"
            :paint-found="false"
            :answers="[]"
            :disabled="!!feedback"
            @select="country => country && answer(country.id)"
            @error="error = $event"
          />
        </div>
        <div
          v-else
          class="answers"
        >
          <button
            v-for="option in question.options"
            :key="option.id"
            class="secondary-button"
            :disabled="!!feedback"
            @click="answer(option.id)"
          >
            <img
              v-if="question.answer === 'flag'"
              :src="flags + option.value + '.svg'"
              :alt="t('aiFlag') + ' ' + (question.options.indexOf(option) + 1)"
            >
            <template v-else>
              {{ label(question.answer, option.value) }}
            </template>
          </button>
        </div>
        <template v-if="feedback">
          <strong role="status">{{ feedback }}</strong>
          <button
            class="primary-button"
            @click="advance"
          >
            {{ t('aiNext') }}
          </button>
        </template>
        <button
          v-else
          class="secondary-button"
          @click="answer(null)"
        >
          {{ t('skip') }}
        </button>
      </template>
      <template v-else>
        <h2>{{ draft?.title }}</h2>
        <button
          class="primary-button"
          @click="play"
        >
          {{ t('aiAgain') }}
        </button>
        <button
          class="secondary-button"
          @click="edit"
        >
          {{ t('aiEdit') }}
        </button>
      </template>
    </div>
    <fieldset
      v-else
      class="stack"
      :disabled="busy"
    >
      <h2>{{ t('designer') }}</h2>
      <span>{{ t('aiIntro') }}</span>
      <small>{{ t('aiConvention') }} · <a
        href="https://www.geonames.org/"
        target="_blank"
        rel="noopener noreferrer"
      >GeoNames</a></small>
      <button
        v-if="broken"
        class="secondary-button"
        @click="clear"
      >
        {{ t('aiReset') }}
      </button>
      <section
        v-if="draft"
        class="stack preview"
      >
        <small>{{ t(memory ? 'aiMemory' : 'aiDraft') }}</small>
        <strong>{{ draft.title }}</strong>
        <div
          v-for="(stage, i) in draft.stages"
          :key="i"
        >
          {{ t('aiStage', { number: i + 1, count: stage.rounds }) }} · {{ t(stage.region === 'world' ? 'aiWorld' : stage.region) }}<br>
          {{ t(fields[stage.prompt]) }} → {{ t(fields[stage.answer]) }} · {{ t('aiPoints', { count: stage.points }) }}
          <span v-if="stage.reviewMisses"> · {{ t('aiReview') }}</span>
        </div>
        <button
          class="primary-button"
          @click="play"
        >
          {{ t('play') }}
        </button>
        <button
          class="secondary-button"
          @click="clear"
        >
          {{ t('aiReset') }}
        </button>
        <button
          class="secondary-button"
          @click="share"
        >
          {{ t(shared ? 'aiCopied' : 'aiShare') }}
        </button>
        <textarea
          v-if="showJson"
          readonly
          :value="JSON.stringify(draft)"
          :aria-label="t('aiPaste')"
        />
      </section>
      <label for="ai-input">{{ t('aiPrompt') }}</label>
      <textarea
        id="ai-input"
        v-model="prompt"
        rows="3"
        maxlength="2000"
        :placeholder="t('aiExample')"
        @input="copied = false"
      />
      <button
        v-if="offline"
        class="secondary-button"
        @click="refresh"
      >
        {{ t('aiRefresh') }}
      </button>
      <small>{{ offline ? t('aiFail') : !quota.enabled ? t('aiOff') : !account ? t('aiLogin') : !quota.remaining ? t('aiLimit') : t('aiQuota', {count: quota.remaining}) }}</small>
      <button
        v-if="quota.enabled && !offline"
        class="primary-button"
        :disabled="!quota.remaining || !prompt.trim()"
        @click="generate"
      >
        {{ t(busy ? 'aiBusy' : 'aiSend') }}
      </button>
      <button
        v-if="!draft"
        class="secondary-button"
        @click="sample"
      >
        {{ t('aiSample') }}
      </button>
      <details>
        <summary>{{ t('aiManual') }}</summary>
        <div class="stack">
          <span>{{ t('aiHow') }}</span>
          <textarea
            ref="manual"
            readonly
            :value="instructions"
            :aria-label="t('aiCopy')"
          />
          <button
            class="secondary-button"
            @click="copy"
          >
            {{ t(copied ? 'aiCopied' : 'aiCopy') }}
          </button>
          <textarea
            v-model="pasted"
            maxlength="24576"
            :placeholder="t('aiPaste')"
            :aria-label="t('aiPaste')"
          />
          <button
            class="primary-button"
            :disabled="!pasted.trim()"
            @click="importGame"
          >
            {{ t('aiImport') }}
          </button>
        </div>
      </details>
    </fieldset>
    <p
      v-if="error"
      role="alert"
    >
      {{ t(error) }}
    </p>
  </dialog>
</template>

<style scoped>
.creator {
  max-width: 540px;
  overflow-wrap: anywhere;
  padding: 28px 22px;
}

.stack {
  display: grid;
  gap: 12px;
  min-width: 0;
  margin: 0;
  border: 0;
  padding: 0;
}

.preview {
  background: #192b34;
  padding: 14px;
  border-radius: 12px;
}

h2 {
  margin: 0 28px 0 0;
}

small {
  color: #b6cdc9;
  margin-right: 22px;
}

textarea {
  min-width: 0;
  width: 100%;
  padding: 10px;
  color: inherit;
  background: #0a141b;
  border: 1px solid #49616e;
  border-radius: 8px;
  font: inherit;
  resize: vertical;
}

summary {
  padding: 8px 0;
}

.answers {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.answers button {
  padding: 10px;
}

img {
  width: 80px;
  max-width: 100%;
  max-height: 60px;
  object-fit: contain;
}

.map {
  height: min(45svh, 380px);
}

[role="alert"] {
  color: #ffb59f;
}
</style>
