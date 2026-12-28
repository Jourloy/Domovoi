// Both the local MCP server and the sandboxed shell use the same account and allowance.
// Only API responses from our own site can supply file contents or a signed download URL.
const { randomUUID } = require('crypto');
const fs = require('fs');

const usage = `domovoi services                   enabled services, what the owner wants made with each (purpose), attempts and limits shared by all agents
domovoi gemini-image --file -      one 1K picture, up to 2000 characters
domovoi gemini-text --file -       text or translation, up to 2000 characters
domovoi elevenlabs-speech --voice VOICE_ID --file -    spoken line up to 500 characters
domovoi elevenlabs-sound --seconds N --file -          effect of 1–10 seconds, up to 450 characters
domovoi scenario-model --model MODEL | scenario-train --model MODEL    existing training set in Scenario
domovoi scenario-generate --model BASE [--style LORA] [--seed N] --file -
domovoi scenario-job --task JOB | scenario-asset --asset ASSET    download a finished image
For a cost estimate only, add --preview to a paid command. In a run the issue is fixed.
domovoi tripo-upload --attach PATH    send one approved PNG or JPEG reference to Tripo for an image key (one attempt)
domovoi tripo                      available Tripo Studio MCP tools with their input schemas
domovoi tripo --tool NAME --file -    call one of them with JSON arguments from stdin
domovoi meshy                      available Meshy MCP tools with their input schemas
domovoi meshy --tool NAME --file -    call one of them; meshy_download_model saves the model in the run`;

async function site(app, body) {
  if (body && app.serviceIssue) body.issue = app.serviceIssue;
  return app.request(body ? 'POST' : 'GET', await app.ws(body ? '/services/run' : '/services'), body);
}

const text = { type: 'string' };
const flag = { type: 'boolean' };
const spending = { issue: text, preview: flag };
const generate = (tool, options = {}) => ({
  options: { ...spending, text, ...options },
  async run(app, values, id, files, keep) {
    const body = { ...values, tool };
    if (tool === 'elevenlabs_sound') body.seconds = Number(values.seconds);
    const result = await site(app, body);
    if (!result.base64) return result;
    return { path: await keep({ id: randomUUID(), fileName: result.fileName, base64: result.base64 }) };
  },
});

function payload(result) {
  if (result.structuredContent) return result.structuredContent;
  const text = result.content?.find((part) => part.type === 'text')?.text;
  try { return JSON.parse(text); } catch { return null; }
}

function address(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid asset transfer address.');
  return url;
}

// Send only the file chosen with --attach. The signed URL and headers stay inside the tray app.
async function upload(app, values, id, files) {
  if (files.length !== 1 || fs.statSync(files[0].copy).size > 10 * 1024 * 1024) throw new Error('Attach one PNG or JPEG up to 10 MiB.');
  const bytes = await fs.promises.readFile(files[0].copy);
  const magic = bytes.subarray(0, 8).toString('hex');
  const type = magic === '89504e470d0a1a0a' ? 'image/png' : magic.startsWith('ffd8ff') ? 'image/jpeg' : null;
  if (!type) throw new Error('Attach one PNG or JPEG reference.');
  const result = await site(app, { ...values, tool: 'tripo', name: 'tripo_create_image_upload_grant', arguments: { size_bytes: bytes.length, content_type: type } });
  if (result.status) return result;
  const grant = payload(result)?.upload_grant;
  if (result.isError || !grant?.upload_url || !grant.object_key) throw new Error('Tripo did not grant an image upload.');
  const headers = new Headers(grant.required_headers);
  headers.set('Content-Type', type);
  const response = await fetch(address(grant.upload_url), { method: 'PUT', body: bytes, headers, redirect: 'error', signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`Tripo upload failed (${response.status}).`);
  return { image_key: grant.object_key };
}

// A native Tripo or Meshy tool. Only read a download from the server's own response, never from tool arguments.
async function native(app, name, args, keep, controls) {
  if (name === 'tripo_create_image_upload_grant') throw new Error('Use domovoi tripo-upload --attach PATH for a local reference.');
  const service = name.startsWith('meshy_') ? 'meshy' : 'tripo';
  const result = await site(app, { ...controls, tool: service, name, arguments: args });
  if (result.status) return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
  if (!['tripo_get_model_export', 'meshy_download_model'].includes(name) || result.isError) return result;
  const data = payload(result);
  const asset = data?.export ?? data?.model_export ?? data;
  const href = asset?.download_url ?? asset?.url;
  if (typeof href !== 'string') return result;
  const url = address(href);
  const ext = String(asset.format ?? url.pathname.split('.').pop()).toLowerCase();
  const fileName = `model.${['glb', 'fbx', 'obj', 'usdz', 'stl', 'zip', 'gltf', '3mf', 'blend'].includes(ext) ? ext : 'bin'}`;
  const path = await keep({ id: randomUUID(), fileName, downloadUrl: url.href, redirect: 'error' });
  return { content: [{ type: 'text', text: JSON.stringify({ path }) }] };
}

// The catalogue of a native service, or one call with JSON arguments from stdin.
const catalogue = (service, label) => ({
  options: { ...spending, tool: text, text },
  async run(app, values, id, files, keep) {
    if (!values.tool) return site(app, { tool: service + '_tools' });
    const { tool, text, ...controls } = values;
    if (!tool.startsWith(service + '_')) throw new Error(`Choose a tool from domovoi ${service}.`);
    const result = await native(app, tool, JSON.parse(text ?? '{}'), keep, controls);
    if (result.isError) throw new Error(result.content?.[0]?.text || label + ' failed. Check the original task before retrying.');
    return result.structuredContent ?? result.content;
  },
});

const commands = {
  services: { options: {}, run: (app) => site(app) },
  'gemini-image': generate('gemini_image'),
  'gemini-text': generate('gemini_text'),
  'elevenlabs-sound': generate('elevenlabs_sound', { seconds: text }),
  'elevenlabs-speech': generate('elevenlabs_speech', { voice: text }),
  'tripo-upload': { options: spending, attach: true, run: upload },
  tripo: catalogue('tripo', 'Tripo'),
  meshy: catalogue('meshy', 'Meshy'),
};

const tools = {
  get_services: { command: 'services', reads: true, about: 'Check access, what the owner wants made with each service (purpose), used attempts and limits before generating. unlimited: the limits are off, spend while the balance covers the estimate.' },
  gemini_image: { command: 'gemini-image', needs: ['text'], about: 'Generate a 1K reference or texture from a prompt up to 2000 characters. Returns a local path. Costs one attempt.' },
  gemini_text: { command: 'gemini-text', needs: ['text'], about: 'Generate or translate game text. Up to 2000 input characters and 1024 output tokens. Costs one attempt.' },
  elevenlabs_sound: { command: 'elevenlabs-sound', needs: ['text', 'seconds'], about: 'Generate an MP3 sound effect. Describe it in up to 450 characters. Returns a local path. Costs one attempt.' },
  elevenlabs_speech: { command: 'elevenlabs-speech', needs: ['text', 'voice'], about: 'Voice a line of up to 500 characters. Returns a local MP3 path. Costs one attempt.' },
  upload_tripo_image: { command: 'tripo-upload', needs: ['attach'], about: 'Upload one approved local PNG or JPEG reference up to 10 MiB to Tripo. Returns image_key. Costs one attempt.' },
  tripo: { command: 'tripo', about: 'Discover Tripo schemas if native tools are missing. With tool and text, call once using those JSON arguments. Upload, generation and export each cost one attempt.' },
  meshy: { command: 'meshy', about: 'Discover Meshy schemas if native tools are missing. With tool and text, call once using those JSON arguments. Generation, editing and download each cost one attempt.' },
};

// Use only provider result fields for downloads, never an agent-supplied input URL.
async function asset(result, keep) {
  const href = result.asset?.url;
  if (!href) return result;
  const url = address(href);
  if (!url.hostname.endsWith('.scenario.com')) throw new Error('Unexpected asset host.');
  const ext = url.pathname.split('.').pop().toLowerCase();
  const suffix = ['jpeg', 'jpg', 'png', 'webp'].includes(ext) ? ext : 'bin';
  const path = await keep({ id: randomUUID(), fileName: 'asset.' + suffix, downloadUrl: url.href, redirect: 'error' });
  return { path, status: result.status, id: result.id ?? result.asset?.id };
}

function job(name, needs, about, optional = [], reads = false) {
  const command = name.replaceAll('_', '-');
  const options = reads ? {} : { ...spending };
  for (const field of [...needs, ...optional]) options[field] = text;
  tools[name] = { command, needs, about, reads };
  commands[command] = {
    options,
    async run(app, values, id, files, keep) {
      const body = { tool: name, ...values };
      if (values.seed !== undefined) {
        const integer = Number(values.seed);
        if (!Number.isSafeInteger(integer)) throw new Error('seed must be an integer.');
        body.seed = integer;
      }
      const result = await site(app, body);
      if (name === 'scenario_asset') return asset(result, keep);
      return result;
    },
  };
}

job('scenario_model', ['model'], 'Check a Scenario model and its inputs or training progress.', [], true);
job('scenario_train', ['model'], 'Train an existing Scenario model on its prepared dataset.');
job('scenario_generate', ['model', 'text'], 'Generate one image using a compatible Scenario base model, optional trained style and seed.', ['style', 'seed']);
job('scenario_job', ['task'], 'Check a Scenario job for result asset IDs.', [], true);
job('scenario_asset', ['asset'], 'Download a finished Scenario image by asset ID.', [], true);

module.exports = { commands, tools, usage, native };
