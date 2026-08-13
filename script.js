/* =========================================================
   ATMOS — Weather Instrument Console
   ---------------------------------------------------------
   Data source: Open-Meteo (https://open-meteo.com)
   Chosen because it needs NO API key, which keeps the focus
   on the actual JS concepts being demonstrated:
     - fetch() + async/await
     - Promise-based error handling (try/catch, AbortController)
     - parsing deeply nested JSON
     - debounced live search against a REST endpoint
   ========================================================= */

const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

// ---------------------------------------------------------
// DOM references, grabbed once
// ---------------------------------------------------------
const el = {
  form:        document.getElementById('searchForm'),
  input:       document.getElementById('cityInput'),
  searchBtn:   document.getElementById('searchBtn'),
  suggestions: document.getElementById('suggestions'),
  status:      document.getElementById('status'),
  panelGrid:   document.getElementById('panelGrid'),
  unitToggle:  document.getElementById('unitToggle'),

  locationName: document.getElementById('locationName'),
  locationMeta: document.getElementById('locationMeta'),
  dialFill:     document.getElementById('dialFill'),
  dialTicks:    document.getElementById('dialTicks'),
  tempValue:    document.getElementById('tempValue'),
  tempUnit:     document.getElementById('tempUnit'),
  conditionLabel: document.getElementById('conditionLabel'),
  feelsLike:    document.getElementById('feelsLike'),
  dayNight:     document.getElementById('dayNight'),

  humidityValue: document.getElementById('humidityValue'),
  humidityBar:   document.getElementById('humidityBar'),
  windValue:     document.getElementById('windValue'),
  windDir:       document.getElementById('windDir'),
  compassNeedle: document.getElementById('compassNeedle'),
  pressureValue: document.getElementById('pressureValue'),
  precipValue:   document.getElementById('precipValue'),

  hourlyStrip: document.getElementById('hourlyStrip'),
  dailyList:   document.getElementById('dailyList'),
  recentPanel: document.getElementById('recentPanel'),
  recentChips: document.getElementById('recentChips'),
  lastUpdated: document.getElementById('lastUpdated'),
};

// ---------------------------------------------------------
// App state
// ---------------------------------------------------------
const state = {
  unit: 'C',            // 'C' | 'F'
  lastPayload: null,    // last successful weather response, kept so unit
                         // toggle can re-render without re-fetching
  recent: [],            // in-memory only — kept for the session, no
                          // localStorage, so the demo behaves identically
                          // whether it's opened as a file or embedded
  suggestAbort: null,    // AbortController for the live-search calls
  forecastAbort: null,   // AbortController for the forecast call
};

// ---------------------------------------------------------
// WMO weather codes -> { label, icon, tone }
// Open-Meteo returns a numeric weather_code; this table is
// the "translation layer" between raw API data and UI copy.
// ---------------------------------------------------------
const WEATHER_CODES = {
  0:  { label: 'Clear sky',            icon: 'sun' },
  1:  { label: 'Mostly clear',         icon: 'sun' },
  2:  { label: 'Partly cloudy',        icon: 'cloud-sun' },
  3:  { label: 'Overcast',             icon: 'cloud' },
  45: { label: 'Fog',                  icon: 'fog' },
  48: { label: 'Rime fog',             icon: 'fog' },
  51: { label: 'Light drizzle',        icon: 'drizzle' },
  53: { label: 'Drizzle',              icon: 'drizzle' },
  55: { label: 'Dense drizzle',        icon: 'drizzle' },
  56: { label: 'Freezing drizzle',     icon: 'drizzle' },
  57: { label: 'Freezing drizzle',     icon: 'drizzle' },
  61: { label: 'Light rain',           icon: 'rain' },
  63: { label: 'Rain',                 icon: 'rain' },
  65: { label: 'Heavy rain',           icon: 'rain' },
  66: { label: 'Freezing rain',        icon: 'rain' },
  67: { label: 'Freezing rain',        icon: 'rain' },
  71: { label: 'Light snow',           icon: 'snow' },
  73: { label: 'Snow',                 icon: 'snow' },
  75: { label: 'Heavy snow',           icon: 'snow' },
  77: { label: 'Snow grains',          icon: 'snow' },
  80: { label: 'Rain showers',         icon: 'rain' },
  81: { label: 'Rain showers',         icon: 'rain' },
  82: { label: 'Violent showers',      icon: 'rain' },
  85: { label: 'Snow showers',         icon: 'snow' },
  86: { label: 'Heavy snow showers',   icon: 'snow' },
  95: { label: 'Thunderstorm',         icon: 'storm' },
  96: { label: 'Thunderstorm + hail',  icon: 'storm' },
  99: { label: 'Thunderstorm + hail',  icon: 'storm' },
};

const ICONS = {
  sun:      '<circle cx="12" cy="12" r="4.2" fill="currentColor"/><g stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><line x1="12" y1="2.5" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="21.5"/><line x1="2.5" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="21.5" y2="12"/><line x1="4.9" y1="4.9" x2="6.7" y2="6.7"/><line x1="17.3" y1="17.3" x2="19.1" y2="19.1"/><line x1="4.9" y1="19.1" x2="6.7" y2="17.3"/><line x1="17.3" y1="6.7" x2="19.1" y2="4.9"/></g>',
  'cloud-sun': '<circle cx="8" cy="9" r="3.2" fill="currentColor"/><path d="M6 19a4.5 4.5 0 0 1-.5-8.97A5 5 0 0 1 15 8.5 4 4 0 0 1 15.5 16.5H6z" fill="none" stroke="currentColor" stroke-width="1.5"/>',
  cloud:    '<path d="M6.5 18a4.5 4.5 0 0 1-.5-8.97A5.5 5.5 0 0 1 16.9 7.5 4.25 4.25 0 0 1 16.5 16 4.4 4.4 0 0 1 16.5 18H6.5z" fill="none" stroke="currentColor" stroke-width="1.5"/>',
  fog:      '<path d="M6.5 12a4.5 4.5 0 0 1-.4-8.98A5.5 5.5 0 0 1 16.9 5.5 4.25 4.25 0 0 1 16.5 10" fill="none" stroke="currentColor" stroke-width="1.4"/><g stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><line x1="3" y1="15" x2="21" y2="15"/><line x1="5" y1="18.5" x2="19" y2="18.5"/></g>',
  drizzle:  '<path d="M6.5 11a4.5 4.5 0 0 1-.4-8.97A5.5 5.5 0 0 1 16.9 4.5 4.25 4.25 0 0 1 16.5 9" fill="none" stroke="currentColor" stroke-width="1.4"/><g stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><line x1="8" y1="14" x2="7" y2="17"/><line x1="12" y1="14" x2="11" y2="17"/><line x1="16" y1="14" x2="15" y2="17"/></g>',
  rain:     '<path d="M6.5 11a4.5 4.5 0 0 1-.4-8.97A5.5 5.5 0 0 1 16.9 4.5 4.25 4.25 0 0 1 16.5 9" fill="none" stroke="currentColor" stroke-width="1.4"/><g stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><line x1="7" y1="14" x2="5.5" y2="19"/><line x1="12" y1="14" x2="10.5" y2="19"/><line x1="17" y1="14" x2="15.5" y2="19"/></g>',
  snow:     '<path d="M6.5 11a4.5 4.5 0 0 1-.4-8.97A5.5 5.5 0 0 1 16.9 4.5 4.25 4.25 0 0 1 16.5 9" fill="none" stroke="currentColor" stroke-width="1.4"/><g stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><line x1="7" y1="14.5" x2="7" y2="19"/><line x1="4.7" y1="16.7" x2="9.3" y2="16.7"/><line x1="17" y1="14.5" x2="17" y2="19"/><line x1="14.7" y1="16.7" x2="19.3" y2="16.7"/></g>',
  storm:    '<path d="M6.5 11a4.5 4.5 0 0 1-.4-8.97A5.5 5.5 0 0 1 16.9 4.5 4.25 4.25 0 0 1 16.5 9" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M12.5 13.5L9.5 18h3l-1.5 4 4.5-6h-3l1.5-2.5z" fill="currentColor"/>',
};

function iconSvg(name, cls){
  return `<svg class="${cls || ''}" viewBox="0 0 24 24" fill="none" aria-hidden="true">${ICONS[name] || ICONS.cloud}</svg>`;
}

// ---------------------------------------------------------
// Small utilities
// ---------------------------------------------------------
function debounce(fn, delay){
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

function cToF(c){ return (c * 9) / 5 + 32; }

function formatTemp(celsius){
  const value = state.unit === 'C' ? celsius : cToF(celsius);
  return Math.round(value);
}

function windDirLabel(deg){
  const dirs = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
  return dirs[Math.round(deg / 22.5) % 16];
}

function showStatus(kind, message){
  el.status.className = `status is-visible ${kind}`;
  el.status.innerHTML = kind === 'loading'
    ? `<span class="dot"></span> ${message}`
    : message;
}

function hideStatus(){
  el.status.className = 'status';
  el.status.innerHTML = '';
}

// ---------------------------------------------------------
// STEP 1 — Live city search (geocoding), debounced
// Demonstrates: fetch + async/await, AbortController to
// cancel a stale in-flight request when the user keeps typing.
// ---------------------------------------------------------
async function fetchCitySuggestions(query){
  if (state.suggestAbort) state.suggestAbort.abort();
  const controller = new AbortController();
  state.suggestAbort = controller;

  const url = `${GEOCODE_URL}?name=${encodeURIComponent(query)}&count=6&language=en&format=json`;

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`Geocoding failed (HTTP ${res.status})`);
    const data = await res.json();
    renderSuggestions(data.results || []);
  } catch (err) {
    if (err.name === 'AbortError') return; // expected — a newer keystroke won
    console.error('Suggestion fetch failed:', err);
    el.suggestions.hidden = true;
  }
}

const debouncedSuggest = debounce((q) => {
  if (q.trim().length < 2) { el.suggestions.hidden = true; return; }
  fetchCitySuggestions(q.trim());
}, 350);

function renderSuggestions(results){
  if (!results.length) { el.suggestions.hidden = true; return; }

  el.suggestions.innerHTML = results.map((r, i) => {
    const region = [r.admin1, r.country].filter(Boolean).join(', ');
    return `<li data-index="${i}" data-lat="${r.latitude}" data-lon="${r.longitude}"
                data-name="${r.name}" data-region="${region}">
              <span>${r.name}</span><small>${region}</small>
            </li>`;
  }).join('');
  el.suggestions.hidden = false;
}

el.suggestions.addEventListener('click', (e) => {
  const li = e.target.closest('li');
  if (!li) return;
  el.suggestions.hidden = true;
  el.input.value = li.dataset.name;
  loadWeather({
    name: li.dataset.name,
    region: li.dataset.region,
    lat: parseFloat(li.dataset.lat),
    lon: parseFloat(li.dataset.lon),
  });
});

el.input.addEventListener('input', (e) => debouncedSuggest(e.target.value));

document.addEventListener('click', (e) => {
  if (!el.suggestions.contains(e.target) && e.target !== el.input) {
    el.suggestions.hidden = true;
  }
});

// ---------------------------------------------------------
// STEP 2 — Resolve a typed city name to coordinates, then
// fetch the actual forecast. Two dependent async calls,
// chained with await rather than nested .then() callbacks.
// ---------------------------------------------------------
async function resolveCity(name){
  const url = `${GEOCODE_URL}?name=${encodeURIComponent(name)}&count=1&language=en&format=json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not reach geocoding service (HTTP ${res.status})`);

  const data = await res.json();
  if (!data.results || data.results.length === 0) {
    throw new Error(`No station found for "${name}". Check the spelling and try again.`);
  }

  const match = data.results[0];
  return {
    name: match.name,
    region: [match.admin1, match.country].filter(Boolean).join(', '),
    lat: match.latitude,
    lon: match.longitude,
  };
}

// ---------------------------------------------------------
// STEP 3 — Fetch the forecast for known coordinates.
// This is the "complex nested JSON" endpoint: it returns
// current / hourly / daily blocks, each an object of
// parallel arrays keyed by variable name.
// ---------------------------------------------------------
async function fetchForecast(lat, lon){
  if (state.forecastAbort) state.forecastAbort.abort();
  const controller = new AbortController();
  state.forecastAbort = controller;

  const params = new URLSearchParams({
    latitude: lat,
    longitude: lon,
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m,surface_pressure,is_day',
    hourly: 'temperature_2m,weather_code',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum',
    timezone: 'auto',
    forecast_days: '7',
  });

  const res = await fetch(`${FORECAST_URL}?${params.toString()}`, { signal: controller.signal });
  if (!res.ok) throw new Error(`Forecast service returned HTTP ${res.status}`);
  return res.json();
}

// ---------------------------------------------------------
// Orchestrator — ties resolveCity + fetchForecast together
// with full error handling for the three ways this can fail:
// network offline, bad city name, or a non-2xx API response.
// ---------------------------------------------------------
async function loadWeather(known){
  el.searchBtn.disabled = true;
  el.panelGrid.hidden = true;
  showStatus('loading', `Locating station${known?.name ? ` — ${known.name}` : ''}…`);

  try {
    const place = known && known.lat != null ? known : await resolveCity(known.name || known);
    showStatus('loading', `Pulling live readout for ${place.name}…`);

    const payload = await fetchForecast(place.lat, place.lon);

    state.lastPayload = { place, payload };
    render(place, payload);
    addRecent(place);
    hideStatus();
    el.panelGrid.hidden = false;

  } catch (err) {
    if (err.name === 'AbortError') return;

    console.error('loadWeather failed:', err);
    let message = err.message || 'Something went wrong while fetching weather data.';

    // Distinguish "no internet" from a normal API error for a clearer message
    if (!navigator.onLine) {
      message = 'You appear to be offline. Reconnect and try scanning again.';
    }
    showStatus('error', `⚠ ${message}`);
  } finally {
    el.searchBtn.disabled = false;
  }
}

// ---------------------------------------------------------
// Rendering — walks the nested JSON and paints every panel.
// Kept as one function per concern so each is easy to test.
// ---------------------------------------------------------
function render(place, payload){
  setWeatherScene(payload.current.weather_code, payload.current.is_day);
  renderHeader(place, payload.current, payload.current_units);
  renderDial(payload.current, payload.current_units);
  renderCluster(payload.current, payload.current_units);
  renderHourly(payload.hourly);
  renderDaily(payload.daily);
  el.lastUpdated.textContent = `Last synced ${new Date().toLocaleTimeString()}`;
}

const WEATHER_SCENE_CLASSES = ['weather--clear','weather--partly-cloudy','weather--cloudy','weather--fog','weather--rain','weather--snow','weather--storm'];
const TIME_SCENE_CLASSES = ['time--day','time--night'];

function getWeatherScene(weatherCode){
  const meta = WEATHER_CODES[weatherCode] || { icon: 'cloud' };
  switch (meta.icon) {
    case 'sun': return 'clear';
    case 'cloud-sun': return 'partly-cloudy';
    case 'cloud': return 'cloudy';
    case 'fog': return 'fog';
    case 'drizzle':
    case 'rain': return 'rain';
    case 'snow': return 'snow';
    case 'storm': return 'storm';
    default: return 'cloudy';
  }
}

function setWeatherScene(weatherCode, isDay){
  document.body.classList.remove(...WEATHER_SCENE_CLASSES, ...TIME_SCENE_CLASSES);
  document.body.classList.add(`weather--${getWeatherScene(weatherCode)}`);
  document.body.classList.add(isDay ? 'time--day' : 'time--night');
}

function renderHeader(place, current, units){
  el.locationName.textContent = place.region ? `${place.name}` : place.name;
  el.locationMeta.textContent = `${place.region || '—'} · ${place.lat.toFixed(2)}°, ${place.lon.toFixed(2)}°`;
}

function renderDial(current, units){
  const tempC = current.temperature_2m;
  const display = formatTemp(tempC);
  const meta = WEATHER_CODES[current.weather_code] || { label: 'Unknown', icon: 'cloud' };

  el.tempValue.textContent = display;
  el.tempUnit.textContent = `°${state.unit}`;
  el.conditionLabel.textContent = meta.label;
  el.feelsLike.textContent = `${formatTemp(current.apparent_temperature)}°${state.unit}`;
  el.dayNight.textContent = current.is_day ? 'Daylight' : 'Night';

  // Map temperature (-20°C..45°C) onto the dial's full 360° sweep
  const circumference = 578; // 2 * PI * r(92)
  const min = -20, max = 45;
  const pct = Math.min(1, Math.max(0, (tempC - min) / (max - min)));
  const offset = circumference - pct * circumference;
  el.dialFill.style.strokeDashoffset = offset;

  // colour the dial by temperature band
  el.dialFill.style.stroke =
    tempC <= 5 ? 'var(--sky)' :
    tempC >= 32 ? 'var(--alert)' :
    'var(--brass)';

  drawTicks();
}

function drawTicks(){
  if (el.dialTicks.childElementCount) return; // draw once
  const cx = 110, cy = 110, r1 = 100, r2 = 106;
  let html = '';
  for (let i = 0; i <= 12; i++){
    const angle = (i / 12) * 2 * Math.PI;
    const x1 = cx + r1 * Math.cos(angle), y1 = cy + r1 * Math.sin(angle);
    const x2 = cx + r2 * Math.cos(angle), y2 = cy + r2 * Math.sin(angle);
    html += `<line class="dial__tick" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" />`;
  }
  el.dialTicks.innerHTML = html;
}

function renderCluster(current, units){
  el.humidityValue.textContent = Math.round(current.relative_humidity_2m);
  el.humidityBar.style.width = `${Math.round(current.relative_humidity_2m)}%`;

  el.windValue.textContent = Math.round(current.wind_speed_10m);
  el.windDir.textContent = windDirLabel(current.wind_direction_10m);
  el.compassNeedle.style.transform = `rotate(${current.wind_direction_10m}deg)`;

  el.pressureValue.textContent = Math.round(current.surface_pressure);
  el.precipValue.textContent = current.precipitation.toFixed(1);
}

function renderHourly(hourly){
  // hourly.time / hourly.temperature_2m / hourly.weather_code are
  // parallel arrays — index i across all three describes hour i.
  const nowISO = new Date().toISOString().slice(0, 13);
  const startIdx = hourly.time.findIndex(t => t.slice(0, 13) === nowISO);
  const from = startIdx === -1 ? 0 : startIdx;
  const slice = hourly.time.slice(from, from + 12);

  el.hourlyStrip.innerHTML = slice.map((t, i) => {
    const idx = from + i;
    const hour = new Date(t).getHours();
    const label = i === 0 ? 'Now' : `${hour}:00`;
    const meta = WEATHER_CODES[hourly.weather_code[idx]] || { icon: 'cloud' };
    return `<div class="hour-card ${i === 0 ? 'is-now' : ''}">
              <span class="hour-card__time">${label}</span>
              ${iconSvg(meta.icon, 'hour-card__icon')}
              <span class="hour-card__temp">${formatTemp(hourly.temperature_2m[idx])}°</span>
            </div>`;
  }).join('');
}

function renderDaily(daily){
  const allMax = Math.max(...daily.temperature_2m_max);
  const allMin = Math.min(...daily.temperature_2m_min);
  const span = allMax - allMin || 1;

  el.dailyList.innerHTML = daily.time.map((t, i) => {
    const date = new Date(t);
    const name = i === 0 ? 'Today' : date.toLocaleDateString(undefined, { weekday: 'short' });
    const meta = WEATHER_CODES[daily.weather_code[i]] || { icon: 'cloud' };
    const max = daily.temperature_2m_max[i], min = daily.temperature_2m_min[i];

    const left = ((min - allMin) / span) * 100;
    const width = Math.max(6, ((max - min) / span) * 100);

    return `<div class="day-row">
      <span class="day-row__name">${name}</span>
      ${iconSvg(meta.icon, 'day-row__icon')}
      <span class="day-row__range">
        <span>${formatTemp(min)}°</span>
        <span class="range-track"><span class="range-fill" style="left:${left}%;width:${width}%"></span></span>
        <span>${formatTemp(max)}°</span>
      </span>
      <span class="day-row__precip">${daily.precipitation_sum[i].toFixed(1)}mm</span>
    </div>`;
  }).join('');
}

// ---------------------------------------------------------
// Recent stations (session memory, no persistence layer)
// ---------------------------------------------------------
function addRecent(place){
  state.recent = [place, ...state.recent.filter(p => p.name !== place.name)].slice(0, 6);
  el.recentChips.innerHTML = state.recent.map(p =>
    `<span class="chip" data-lat="${p.lat}" data-lon="${p.lon}" data-name="${p.name}" data-region="${p.region}">${p.name}</span>`
  ).join('');
  el.recentPanel.hidden = state.recent.length === 0;
}

el.recentChips.addEventListener('click', (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  loadWeather({
    name: chip.dataset.name,
    region: chip.dataset.region,
    lat: parseFloat(chip.dataset.lat),
    lon: parseFloat(chip.dataset.lon),
  });
});

// ---------------------------------------------------------
// Form submit
// ---------------------------------------------------------
el.form.addEventListener('submit', (e) => {
  e.preventDefault();
  const value = el.input.value.trim();
  if (!value) return;
  el.suggestions.hidden = true;
  loadWeather({ name: value });
});

// ---------------------------------------------------------
// Unit toggle — re-renders from the last payload, no re-fetch
// ---------------------------------------------------------
el.unitToggle.addEventListener('click', () => {
  state.unit = state.unit === 'C' ? 'F' : 'C';
  el.unitToggle.querySelector('.unit-toggle__c').classList.toggle('active', state.unit === 'C');
  el.unitToggle.querySelector('.unit-toggle__f').classList.toggle('active', state.unit === 'F');
  if (state.lastPayload) render(state.lastPayload.place, state.lastPayload.payload);
});

// ---------------------------------------------------------
// Boot — load a sensible default station on first paint
// ---------------------------------------------------------
loadWeather({ name: 'Patna', region: 'Bihar, India', lat: 25.5941, lon: 85.1376 });
