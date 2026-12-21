"use strict";

const LIVE_URL = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_month.geojson";
const SAVED_URL = "data/observation.json";
const SVG_NS = "http://www.w3.org/2000/svg";
let quakes = [];

async function load(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);

  const data = await response.json();
  if (!Array.isArray(data.features)) throw new Error("地震データに features の配列がありません。");
  return data;
}

function toQuake(feature) {
  const coordinates = feature?.geometry?.coordinates;
  const properties = feature?.properties;
  if (properties?.type !== "earthquake" || !Array.isArray(coordinates) || coordinates.length < 3) return null;

  const [longitude, latitude, depth] = coordinates;
  const magnitude = properties.mag;
  if (![longitude, latitude, depth, magnitude].every(Number.isFinite)) return null;

  return {
    longitude,
    latitude,
    depth,
    magnitude,
    place: typeof properties.place === "string" ? properties.place : "場所不明"
  };
}

function showGenerated(data) {
  const generated = data.metadata?.generated;
  const date = generated ? new Date(generated) : new Date();
  document.getElementById("generated").textContent = Number.isNaN(date.getTime())
    ? "生成日時不明"
    : new Intl.DateTimeFormat("ja-JP", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    }).format(date);
}

function renderSummary() {
  const count = quakes.length;
  document.getElementById("count").textContent = String(count);
  document.getElementById("record-count").textContent = String(count);

  if (count === 0) {
    document.getElementById("max-mag").textContent = "—";
    document.getElementById("deepest").textContent = "—";
    document.getElementById("max-place").textContent = "対象の地震がありません";
    document.getElementById("deepest-place").textContent = "対象の地震がありません";
    return;
  }

  const largest = quakes.reduce((best, quake) => quake.magnitude > best.magnitude ? quake : best);
  const deepest = quakes.reduce((best, quake) => quake.depth > best.depth ? quake : best);
  document.getElementById("max-mag").textContent = largest.magnitude.toFixed(1);
  document.getElementById("max-place").textContent = largest.place;
  document.getElementById("deepest").textContent = deepest.depth.toFixed(1);
  document.getElementById("deepest-place").textContent = deepest.place;
}

function drawMap() {
  const map = document.getElementById("map");
  map.replaceChildren();

  for (const quake of quakes) {
    const circle = document.createElementNS(SVG_NS, "circle");
    const x = (quake.longitude + 360) % 360;
    const y = 90 - quake.latitude;
    circle.setAttribute("cx", String(x));
    circle.setAttribute("cy", String(y));
    circle.setAttribute("r", "1.25");

    const title = document.createElementNS(SVG_NS, "title");
    title.textContent = `${quake.place} / M${quake.magnitude.toFixed(1)} / 深さ ${quake.depth.toFixed(1)} km`;
    circle.appendChild(title);
    map.appendChild(circle);
  }
}

function countDepth(limit) {
  let under = 0;
  let upto = 0;

  for (const quake of quakes) {
    if (quake.depth < limit) under++;
    if (quake.depth <= limit) upto++;
  }

  return { under, upto, diff: upto - under };
}

function setBar(name, label, amount, total) {
  const percent = total === 0 ? 0 : amount / total * 100;
  const text = document.getElementById(`${name}-text`);
  const bar = document.getElementById(`${name}-bar`);

  text.textContent = `${label} 件（${percent.toFixed(1)}%）`;
  bar.style.width = `${percent}%`;
  bar.parentElement.setAttribute("aria-valuenow", percent.toFixed(1));
}

function prepareBorderRiddle() {
  const { under } = countDepth(10);
  document.getElementById("under-preview").textContent = String(under);

  document.getElementById("reveal-border").addEventListener("click", () => {
    const result = countDepth(10);
    const total = quakes.length;
    document.getElementById("border-total").textContent = String(total);
    document.getElementById("exact-count").textContent = String(result.diff);
    setBar("under", result.under, result.under, total);
    setBar("upto", result.upto, result.upto, total);
    document.getElementById("riddle-result").classList.remove("d-none");
    document.getElementById("reveal-border").disabled = true;
    document.getElementById("reveal-border").textContent = "結果を表示しました";
  }, { once: true });
}

function renderQuestion() {
  const shallow = quakes.filter(quake => quake.depth < 70);
  const deep = quakes.filter(quake => quake.depth >= 70);
  const average = group => group.length
    ? group.reduce((sum, quake) => sum + quake.magnitude, 0) / group.length
    : null;
  const shallowAverage = average(shallow);
  const deepAverage = average(deep);

  document.getElementById("shallow-count").textContent = String(shallow.length);
  document.getElementById("deep-count").textContent = String(deep.length);

  if (shallowAverage === null || deepAverage === null) {
    document.getElementById("shallow-mean").textContent = "—";
    document.getElementById("deep-mean").textContent = "—";
    document.getElementById("question-conclusion").textContent = "比べるためのデータが足りません。";
    document.getElementById("prediction-answer").textContent = "どちらかの深さのグループにデータがありません。";
    return;
  }

  const difference = Math.abs(shallowAverage - deepAverage);
  document.getElementById("shallow-mean").textContent = shallowAverage.toFixed(2);
  document.getElementById("deep-mean").textContent = deepAverage.toFixed(2);
  document.getElementById("shallow-bar").style.width = `${Math.min(shallowAverage / 8 * 100, 100)}%`;
  document.getElementById("deep-bar").style.width = `${Math.min(deepAverage / 8 * 100, 100)}%`;

  if (Math.abs(difference) < 0.005) {
    document.getElementById("question-conclusion").textContent = "2つのグループの平均マグニチュードは、ほぼ同じでした。このデータでは、深さによる差は見られません。";
    document.getElementById("prediction-answer").textContent = "2つのグループの平均はほぼ同じで、予想を支持する差は見られませんでした。";
  } else {
    const largerGroup = shallowAverage > deepAverage ? "浅い" : "深い";
    const smallerGroup = shallowAverage > deepAverage ? "深い" : "浅い";
    const largerMean = Math.max(shallowAverage, deepAverage).toFixed(2);
    const smallerMean = Math.min(shallowAverage, deepAverage).toFixed(2);
    const predictionResult = deepAverage > shallowAverage
      ? "予想どおり、深い地震の平均の方が大きくなりました。"
      : "予想とは異なり、浅い地震の平均の方が大きくなりました。";
    document.getElementById("question-conclusion").textContent =
      `平均では${largerGroup}地震（M${largerMean}）の方が${smallerGroup}地震（M${smallerMean}）より大きく、差は M${difference.toFixed(2)}。このデータでは「深いほど大きい」とは言えませんでした。`;
    document.getElementById("prediction-answer").textContent =
      `平均は浅い地震 M${shallowAverage.toFixed(2)}、深い地震 M${deepAverage.toFixed(2)}。${predictionResult}`;
  }
}

function showLoadError(error) {
  const alert = document.getElementById("load-error");
  alert.textContent = `データを読み込めませんでした。ネット接続と data/observation.json を確認してください。 (${error.message})`;
  alert.classList.remove("d-none");
  console.error("地震データの読み込みに失敗しました。", error);
}

async function start() {
  const status = document.getElementById("status");
  let data;
  let saved = false;

  try {
    data = await load(LIVE_URL);
  } catch (liveError) {
    console.warn("USGS の最新データを取得できないため、保存データを試します。", liveError);
    try {
      data = await load(SAVED_URL);
      saved = true;
    } catch (savedError) {
      showLoadError(savedError);
      return;
    }
  }

  status.textContent = saved ? "保存データ" : "最新データ";
  status.className = `badge ${saved ? "text-bg-warning" : "text-bg-success"}`;
  showGenerated(data);
  quakes = data.features.map(toQuake).filter(Boolean);

  renderSummary();
  drawMap();
  prepareBorderRiddle();
  renderQuestion();
}

void start();
