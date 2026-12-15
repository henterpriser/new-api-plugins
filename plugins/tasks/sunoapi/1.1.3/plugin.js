// Unofficial plugin
// https://github.com/Suno-API/Suno-API
export const meta = {
  apiVersion: 1,
  key: "sunoapi",
  name: "SunoAPI",
  icon: "text",
  description: {
    en: "SunoAPI project music and lyrics generation",
    zh: "SunoAPI 项目 音乐与歌词生成",
  },
  version: "1.1.3",
  author: { name: "QuantumNous" },
  channelTypes: [36],
  models: ["suno_music", "suno_lyrics", "suno_uploads"],
  fetchMode: "batch",
  // Vendor paths already equal the /suno native routes, so no URL changes.
  upstreams: ["vendor", "new_api"],
  usageProfiles: [{
    models: ["suno_uploads"],
    schema: { uploads: { type: "number", unit: "count", description: { en: "Audio import unit price", zh: "音频导入单价" } } },
    examples: [{ label: "audio", facts: { uploads: 1 } }],
  }],
  usageSchema: {
    // Number of generated music or lyrics clips.
    clips: {
      type: "number",
      unit: "count",
      description: { en: "Song or lyrics generation unit price", zh: "生成歌曲或歌词单价" },
    },
    // Suno generation action.
    action: {
      enum: ["music", "lyrics"],
      enumLabels: { music: { en: "Generate songs", zh: "生成歌曲" }, lyrics: { en: "Generate lyrics", zh: "生成歌词" } },
      description: { en: "Generate songs or lyrics", zh: "生成歌曲或歌词" },
    },
  },
  protocols: [{ name: "openai_responses", supports: ["stream", "sync", "background"] }],
  routes: [
    { method: "POST", path: "/suno/submit/:action", type: "submit", decode: "decodeSubmit", render: "renderSubmit" },
    { method: "POST", path: "/suno/uploads/audio", type: "submit", decode: "decodeUpload", render: "renderSubmit" },
    { method: "POST", path: "/suno/fetch", type: "dynamic", decode: "decodeBatch", render: "renderTasks" },
    { method: "GET", path: "/suno/fetch/:task_id", type: "query", render: "renderTask" },
  ],
};

function trimmed(value) {
  return String(value || "").trim();
}

function responsesText(req) {
  const texts = [];
  const input = req.input;
  if (typeof input === "string") texts.push(input);
  else if (Array.isArray(input)) {
    for (const item of input) {
      if (typeof item === "string") {
        texts.push(item);
        continue;
      }
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const content = item.content === undefined ? [item] : Array.isArray(item.content) ? item.content : [item.content];
      for (const part of content) {
        if (typeof part === "string") {
          texts.push(part);
          continue;
        }
        if (!part || typeof part !== "object" || Array.isArray(part)) continue;
        if (["input_text", "text"].includes(part.type) && typeof part.text === "string") texts.push(part.text);
      }
    }
  }
  return texts
    .filter(function (text) {
      return trimmed(text);
    })
    .join("\n");
}

function actionName(ctx) {
  return String((ctx.params || {}).action || ctx.action || "").toUpperCase();
}

function decodeNativeSubmit(ctx) {
  if (!ctx.body || ctx.body.kind !== "json") throw new Error("JSON body required");
  const action = actionName(ctx);
  if (action !== "MUSIC" && action !== "LYRICS") throw new Error("invalid_action");
  const intent = {
    kind: "submit",
    model: action === "MUSIC" ? "suno_music" : "suno_lyrics",
    action: action,
    requestBody: ctx.body.value,
  };
  const body = intent.requestBody;
  if (action === "MUSIC" && body && body.continue_from_task_id !== undefined) {
    if (typeof body.continue_from_task_id !== "string" || !/^task_[A-Za-z0-9_-]{1,100}$/.test(body.continue_from_task_id)) {
      throw new Error("continue_from_task_id must be a gateway task ID");
    }
    if (body.continue_clip_id !== undefined) throw new Error("provide continue_from_task_id or continue_clip_id, not both");
    if (body.task !== undefined && body.task !== "upload_extend") throw new Error("continue_from_task_id requires upload_extend");
    intent.originTaskIds = [body.continue_from_task_id];
  }
  return intent;
}

function decodeNativeBatch(ctx) {
  if (!ctx.body || ctx.body.kind !== "json") throw new Error("JSON body required");
  const body = ctx.body.value || {};
  return { kind: "query", taskIds: Array.isArray(body.ids) ? body.ids : [] };
}

function audioImportBody(source) {
  if (!source || typeof source !== "object" || Array.isArray(source)) throw new Error("audio import requires a JSON object");
  const url = typeof source.url === "string" ? source.url.trim() : "";
  // This is syntax validation only. The provider fetching the URL must enforce
  // public DNS resolution and check each redirect before following it.
  const match = /^https:\/\/([a-z0-9.-]+)(?::443)?(?:[/?][^\s\\#\u0000-\u001f\u007f]*)?$/i.exec(url);
  const host = match ? match[1].toLowerCase() : "";
  const hostname = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/;
  if (url.length > 4096 || host.length > 253 || !hostname.test(host) || /\.(?:local|localhost|internal|localdomain|home|lan|onion|invalid)$/.test(host)) {
    throw new Error("url must be a public HTTPS audio URL without credentials");
  }
  const name = typeof source.name === "string" ? source.name.trim() : "";
  if (!name || name.length > 100) throw new Error("name must contain 1–100 characters");
  const timeout = source.timeout === undefined ? 90 : source.timeout;
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 300) throw new Error("timeout must be an integer between 1 and 300 seconds");
  return { url: url, name: name, timeout: timeout };
}

function decodeNativeUpload(ctx) {
  if (!ctx.body || ctx.body.kind !== "json") throw new Error("JSON body required");
  return { kind: "submit", model: "suno_uploads", action: "UPLOAD", requestBody: audioImportBody(ctx.body.value) };
}

function resolveAudioImport(ctx, body) {
  const id = body.continue_from_task_id;
  const origin = (ctx.originTasks || []).find(function (task) { return task.taskId === id; });
  if (!origin || origin.status !== "SUCCESS" || String(origin.action).toUpperCase() !== "UPLOAD") {
    throw new Error("a completed Suno audio import is required");
  }
  const song = Array.isArray(origin.data) ? origin.data.find(function (item) { return item && typeof item.clipId === "string" && item.clipId.trim(); }) : null;
  if (!song) throw new Error("the completed audio import did not return a clipId");
  body.task = "upload_extend";
  delete body.continue_from_task_id;
  body.continue_clip_id = song.clipId;
}

function validateAndNormalize(ctx) {
  const action = actionName(ctx);
  if (action === "UPLOAD") return { action: action, body: audioImportBody(ctx.requestBody) };
  const body = Object.assign({}, ctx.requestBody || {});
  if (body.make_instrumental === undefined) body.make_instrumental = false;
  if (action === "MUSIC") {
    if (!body.mv) body.mv = "chirp-v3-0";
    if (body.continue_from_task_id !== undefined) resolveAudioImport(ctx, body);
  } else if (action === "LYRICS") {
    if (!body.prompt) throw new Error("prompt_empty");
  } else {
    throw new Error("invalid_action");
  }
  return { action: action, body: body };
}

export function buildSubmitRequest(ctx) {
  const normalized = validateAndNormalize(ctx);
  const incoming = ctx.requestHeaders || {};
  const headers = { Authorization: "Bearer " + ctx.apiKey };
  if (normalized.action === "UPLOAD") headers["Content-Type"] = "application/json";
  else if (typeof incoming["Content-Type"] === "string" && incoming["Content-Type"]) headers["Content-Type"] = incoming["Content-Type"];
  if (typeof incoming.Accept === "string" && incoming.Accept) headers.Accept = incoming.Accept;
  return {
    url: ctx.baseUrl + (normalized.action === "UPLOAD" ? "/suno/uploads/audio" : "/suno/submit/" + normalized.action),
    method: "POST",
    headers: headers,
    body: normalized.body,
    action: normalized.action,
  };
}

export function parseSubmitResponse(ctx, resp) {
  const body = resp.body || {};
  if (body.code !== "success") throw new Error(String(body.message || ""));
  if (actionName(ctx) === "UPLOAD" && (typeof body.data !== "string" || !body.data.trim())) throw new Error("invalid upload task_id");
  if (!body.data) throw new Error("task_id is empty");
  // The native create presenter runs after persistence, so retaining the
  // acknowledgement message is required to preserve Suno's submit envelope.
  // The first pre-poll status view therefore contains this temporary message;
  // the first provider poll replaces task.data with the normal Suno payload.
  return { taskId: body.data, taskData: { message: String(body.message || "") } };
}

export function extractUsage(ctx) {
  if (ctx.usagePurpose === "billing_ratios") return null;
  const model = trimmed(ctx.upstreamModel || ctx.model || (ctx.requestBody || {}).model).toLowerCase();
  if (model === "suno_uploads" || actionName(ctx) === "UPLOAD") return { uploads: 1 };
  const action = actionName(ctx).toLowerCase() || (model === "suno_lyrics" ? "lyrics" : "music");
  return { clips: action === "lyrics" ? 1 : 2, action: action };
}

export function buildBatchQueryRequest(ctx, tasks) {
  return {
    url: ctx.baseUrl + "/suno/fetch",
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + ctx.apiKey },
    body: {
      ids: (tasks || []).map(function (task) {
        return task.taskId;
      }),
    },
  };
}

// Required v1 per-task hooks remain defined for contract compatibility. Suno's
// host polling path uses the batch hooks below.
export function buildQueryRequest(ctx) {
  return buildBatchQueryRequest(ctx, [ctx]);
}

export function parseBatchResult(ctx, body) {
  if (body.code !== "success") throw new Error(String(body.message || ""));
  return (body.data || []).map(function (item) {
    return {
      taskId: item.task_id || "",
      action: item.action || "",
      status: item.status || "",
      progress: item.progress || "",
      reason: item.fail_reason || "",
      submitTime: item.submit_time || 0,
      startTime: item.start_time || 0,
      finishTime: item.finish_time || 0,
      data: item.data,
    };
  });
}

export function parseTaskResult(ctx, body) {
  const results = parseBatchResult(ctx, { code: 200, data: [body] });
  return results.length ? results[0] : { status: "UNKNOWN" };
}

function artifactData(ctx) {
  const data = (ctx && ctx.data) || [];
  if (data.data && typeof data.data === "object" && data.data.task_id && Object.prototype.hasOwnProperty.call(data.data, "data")) {
    const nested = data.data.data;
    return Array.isArray(nested) ? nested : nested && typeof nested === "object" ? [nested] : [];
  }
  return Array.isArray(data) ? data : data && typeof data === "object" ? [data] : [];
}

function artifactKey(type, song) {
  return type + "-" + utils.hmacSHA256(String(song.clipId || song.id || ""), "new-api:suno:artifact-key");
}

function mediaUrl(song, type) {
  if (type === "audio") return trimmed(song.audio_url || song.audioUrl || song.cld2AudioUrl);
  if (type === "cover") return trimmed(song.image_url || song.imageUrl || song.cld2ImageUrl);
  if (type === "video") return trimmed(song.video_url || song.videoUrl || song.cld2VideoUrl);
  return "";
}

export function listArtifacts(task) {
  if (task.status !== "SUCCESS") return [];
  const artifacts = [];
  for (const song of artifactData(task)) {
    if (!song || !String(song.clipId || song.id || "").trim()) continue;
    if (mediaUrl(song, "audio")) {
      artifacts.push({ key: artifactKey("audio", song), type: "audio", mimeType: "audio/mp4" });
    }
    if (mediaUrl(song, "cover")) {
      artifacts.push({ key: artifactKey("cover", song), type: "image" });
    }
    if (mediaUrl(song, "video")) {
      artifacts.push({ key: artifactKey("video", song), type: "video", mimeType: "video/mp4" });
    }
  }
  return artifacts;
}

export function buildContentRequest(ctx) {
  const song = artifactData(ctx).find(function (item) {
    if (!item || !String(item.clipId || item.id || "").trim()) return false;
    return artifactKey("audio", item) === ctx.artifactKey || artifactKey("cover", item) === ctx.artifactKey || artifactKey("video", item) === ctx.artifactKey;
  });
  if (!song) throw new Error("artifact_not_found");
  let url = "";
  if (artifactKey("audio", song) === ctx.artifactKey) url = mediaUrl(song, "audio");
  if (artifactKey("cover", song) === ctx.artifactKey) url = mediaUrl(song, "cover");
  if (artifactKey("video", song) === ctx.artifactKey) url = mediaUrl(song, "video");
  if (!url) throw new Error("artifact_not_found");
  return { url: url, method: ctx.clientRequest.method, credentialless: true };
}

export function extractUsageOnComplete(task, taskResult, body) {
  if (actionName(task) === "UPLOAD" || trimmed(task.upstreamModel || task.model).toLowerCase() === "suno_uploads") {
    return String(taskResult.status ?? taskResult.Status).toUpperCase() === "SUCCESS" ? { uploads: 1 } : {};
  }
  const values = Array.isArray(body) ? body : body && typeof body === "object" ? [body] : [];
  if (values.length === 0) return {};
  const music = values.some(function (item) {
    return item && (trimmed(item.audio_url) || trimmed(item.video_url));
  });
  return { clips: values.length, action: music ? "music" : "lyrics" };
}

function escapedAttribute(value) {
  return trimmed(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function responseContent(ctx, task) {
  const declared = trimmed(ctx.upstreamModel || ctx.model).toLowerCase();
  const songs = artifactData(task);
  const lyrics = [];
  for (const song of songs) {
    if (!song) continue;
    const text = trimmed(song.text);
    if (!text) continue;
    const title = trimmed(song.title);
    lyrics.push(title ? title + "\n" + text : text);
  }
  const lyricsMode =
    declared === "suno_lyrics" ||
    (declared !== "suno_music" &&
      !songs.some(function (song) {
        return song && trimmed(song.audio_url);
      }));
  if (lyricsMode) {
    return [{ type: "output_text", text: lyrics.join("\n\n") || "Lyrics generation completed.", annotations: [], logprobs: [] }];
  }
  const content = [{ type: "output_text", text: lyrics.join("\n\n") || "Music generation completed.", annotations: [], logprobs: [] }];
  for (const song of songs) {
    if (!song || !trimmed(song.audio_url)) continue;
    const key = artifactKey("audio", song);
    const artifact = ctx && ctx.artifacts && ctx.artifacts[key];
    const url = trimmed(artifact && artifact.url);
    if (!url) throw new Error("audio artifact is unavailable");
    content.push({ type: "output_text", text: '<audio controls src="' + escapedAttribute(url) + '"></audio>', annotations: [], logprobs: [] });
  }
  return content;
}

function responseText(ctx, task) {
  return responseContent(ctx, task)
    .map(function (part) {
      return part.text;
    })
    .join("\n\n");
}

export const protocols = {
  openai_responses: {
    decodeRequest: function (ctx) {
      if (!ctx.body || ctx.body.kind !== "json") throw new Error("JSON body required");
      const req = ctx.body.value;
      if (!req || typeof req !== "object" || Array.isArray(req)) throw new Error("request body must be an object");
      const declared = trimmed(ctx.upstreamModel || ctx.model).toLowerCase();
      if (declared !== "suno_music" && declared !== "suno_lyrics") throw new Error("model must be suno_music or suno_lyrics");
      if (req.input !== undefined && typeof req.input !== "string" && !Array.isArray(req.input)) throw new Error("input must be a string or array");
      if (req.metadata !== undefined && (!req.metadata || typeof req.metadata !== "object" || Array.isArray(req.metadata)))
        throw new Error("metadata must be an object");
      const input = responsesText(req);
      const requestBody = Object.assign({}, req.metadata || {});
      if (declared === "suno_lyrics") {
        if (!trimmed(requestBody.prompt)) requestBody.prompt = input || trimmed(req.prompt);
        if (!trimmed(requestBody.prompt)) throw new Error("input is required");
        return { kind: "submit", model: ctx.model, action: "LYRICS", requestBody: requestBody };
      }
      if (!trimmed(requestBody.gpt_description_prompt)) requestBody.gpt_description_prompt = input || trimmed(req.prompt);
      if (!trimmed(requestBody.gpt_description_prompt) && !trimmed(requestBody.prompt)) throw new Error("input is required");
      return { kind: "submit", model: ctx.model, action: "MUSIC", requestBody: requestBody };
    },
    renderEvents: function (ctx, task, previousState) {
      const status = String(task.status || "UNKNOWN").toUpperCase();
      const value = Number(String(task.progress || "").replace("%", ""));
      const progress = Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
      const state = { status: status, progress: progress };
      if (status === "SUCCESS") {
        const text = responseText(ctx, task);
        const events = previousState && previousState.status === status ? [] : [{ type: "output", data: text }];
        return { events: events, state: state, done: true };
      }
      if (status === "FAILURE")
        return { events: [{ type: "error", code: "task_failed", message: task.fail_reason || "task failed" }], state: state, done: true };
      if (previousState && previousState.status === status && previousState.progress === progress) return { events: [], state: state, done: false };
      const event = { type: "progress", message: status.toLowerCase() };
      if (progress !== null) event.progress = progress;
      return { events: [event], state: state, done: false };
    },
    renderFinal: function (ctx, task) {
      return { output: [{ type: "message", status: "completed", role: "assistant", content: responseContent(ctx, task) }], metadata: { vendor: "sunoapi" } };
    },
  },
};

function nativeTask(task) {
  return {
    created_at: task.created_at || 0,
    updated_at: task.updated_at || 0,
    task_id: task.task_id || "",
    platform: task.platform || "sunoapi",
    status: task.status || "",
    fail_reason: task.fail_reason || "",
    submit_time: task.created_at || 0,
    finish_time: task.finished_at || 0,
    progress: task.progress || "",
    data: task.data === undefined ? null : task.data,
  };
}

function renderNativeResult(ctx, task) {
  const result = nativeTask(task);
  if (task.status !== "SUCCESS") return result;
  result.data = artifactData(task).map(function (song) {
    const projected = Object.assign({}, song);
    for (const type of ["audio", "cover", "video"]) {
      const original = mediaUrl(song, type);
      if (!original) continue;
      const artifact = ctx && ctx.artifacts && ctx.artifacts[artifactKey(type, song)];
      const proxied = trimmed(artifact && artifact.url);
      const fields = type === "audio" ? ["audio_url", "audioUrl", "cld2AudioUrl"]
        : type === "cover" ? ["image_url", "imageUrl", "cld2ImageUrl"]
        : ["video_url", "videoUrl", "cld2VideoUrl"];
      for (const field of fields) {
        if (!trimmed(song[field])) continue;
        if (proxied) projected[field] = proxied;
        else delete projected[field];
      }
    }
    return projected;
  });
  return result;
}

export const native = {
  decodeSubmit: decodeNativeSubmit,
  decodeUpload: decodeNativeUpload,
  decodeBatch: decodeNativeBatch,
  renderSubmit: function (ctx, task) {
    const data = task.data && typeof task.data === "object" ? task.data : {};
    return { code: "success", message: String(data.message || ""), data: String(task.task_id || "") };
  },
  renderTask: function (ctx, task) {
    return { code: "success", message: "", data: renderNativeResult(ctx, task) };
  },
  renderTasks: function (ctx, tasks) {
    return { code: "success", message: "", data: tasks.map(nativeTask) };
  },
  error: function (ctx, error) {
    return { code: error.code, message: error.message, data: null };
  },
};
