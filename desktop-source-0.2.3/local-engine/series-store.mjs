import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

// ============================================================
// ANIMACUAN SERIES STORE
// Version: 1.0.0
// Local JSON storage for Series Voice Profile
// ============================================================

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// local-engine/.. = E:\ANIMACUAN
const PROJECT_ROOT = process.env.ANIMACUAN_DATA_DIR || path.resolve(__dirname, '..');
const PROJECTS_DIR = path.join(PROJECT_ROOT, 'projects');

const DEFAULT_ENGINE = 'gemini';
const DEFAULT_LANGUAGE = 'id-ID';

// ============================================================
// VALIDATION HELPERS
// ============================================================

function getText(value, maxLength = 2000) {
  return String(value ?? '').trim().slice(0, maxLength);
}

function validateId(value, label = 'ID') {
  const id = getText(value, 100);

  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) {
    throw new Error(
      `${label} tidak valid. Gunakan huruf, angka, tanda hubung, atau underscore.`
    );
  }

  return id;
}

function validateSeriesName(value) {
  const name = getText(value, 150);

  if (!name) {
    throw new Error('Nama series tidak boleh kosong.');
  }

  return name;
}

function validateObject(value, label) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    throw new Error(`${label} harus berupa object.`);
  }

  return value;
}

function validateScript(value, label) {
  if (value === undefined || value === null) {
    return null;
  }

  if (typeof value !== 'string') {
    throw new Error(`${label} harus berupa teks.`);
  }

  if (value.length > 120000) {
    throw new Error(`${label} terlalu panjang.`);
  }

  return value;
}

// ============================================================
// PATH HELPERS
// ============================================================

function getSeriesDirectory(seriesId) {
  const id = validateId(seriesId, 'Series ID');

  return path.join(PROJECTS_DIR, id);
}

function getEpisodeDirectory(seriesId, episodeId) {
  const seriesDir = getSeriesDirectory(seriesId);
  const episode = validateId(episodeId, 'Episode ID');

  return path.join(seriesDir, 'episodes', episode);
}

async function ensureDirectory(directory) {
  await fs.mkdir(directory, { recursive: true });
}

async function ensureSeriesStructure(seriesId) {
  const seriesDir = getSeriesDirectory(seriesId);

  await Promise.all([
    ensureDirectory(seriesDir),
    ensureDirectory(path.join(seriesDir, 'voice_profile')),
    ensureDirectory(path.join(seriesDir, 'episodes')),
    ensureDirectory(path.join(seriesDir, 'history'))
  ]);

  return seriesDir;
}

// ============================================================
// FILE HELPERS
// ============================================================

async function readJson(filePath) {
  try {
    const content = await fs.readFile(filePath, 'utf8');
    return JSON.parse(content);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null;
    }

    if (error instanceof SyntaxError) {
      throw new Error(
        `File JSON rusak atau tidak valid: ${path.basename(filePath)}`
      );
    }

    throw error;
  }
}

async function writeJson(filePath, data) {
  await ensureDirectory(path.dirname(filePath));

  const temporaryPath =
    `${filePath}.${randomUUID()}.tmp`;

  try {
    await fs.writeFile(
      temporaryPath,
      JSON.stringify(data, null, 2),
      'utf8'
    );

    await fs.rename(temporaryPath, filePath);

  } catch (error) {
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
}

async function writeText(filePath, content) {
  await ensureDirectory(path.dirname(filePath));

  const temporaryPath =
    `${filePath}.${randomUUID()}.tmp`;

  try {
    await fs.writeFile(
      temporaryPath,
      content,
      'utf8'
    );

    await fs.rename(temporaryPath, filePath);

  } catch (error) {
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
}

// ============================================================
// DEFAULT VOICE PROFILE
// ============================================================

function createDefaultVoiceProfile(seriesId) {
  return {
    profile_id: `${seriesId}_narrator`,
    engine: DEFAULT_ENGINE,
    language: DEFAULT_LANGUAGE,

    // Diisi dengan ID suara Gemini yang dipilih pengguna.
    voice_id: '',

    identity_locked: true,

    character: {
      gender: '',
      age_description: '',
      accent: '',
      personality: ''
    },

    default_delivery: {
      style: 'emotional storytelling',
      consistency: 'high'
    },

    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
}

function normalizeVoiceProfile(seriesId, input) {
  validateObject(input, 'Voice Profile');

  if (input.engine && input.engine !== 'gemini') {
    throw new Error(
      'Series Voice Profile saat ini hanya mendukung Gemini.'
    );
  }

  const defaults = createDefaultVoiceProfile(seriesId);

  const character = input.character &&
    typeof input.character === 'object'
      ? input.character
      : {};

  const delivery = input.default_delivery &&
    typeof input.default_delivery === 'object'
      ? input.default_delivery
      : {};

  return {
    profile_id: getText(
      input.profile_id || defaults.profile_id,
      100
    ),

    engine: DEFAULT_ENGINE,

    language: getText(
      input.language || defaults.language,
      50
    ),

    voice_id: getText(
      input.voice_id || input.voiceId,
      100
    ),

    identity_locked: true,

    character: {
      gender: getText(character.gender, 100),
      age_description: getText(
        character.age_description,
        200
      ),
      accent: getText(character.accent, 500),
      personality: getText(character.personality, 500)
    },

    default_delivery: {
      style: getText(
        delivery.style || defaults.default_delivery.style,
        500
      ),
      consistency: getText(
        delivery.consistency || 'high',
        50
      )
    },

    created_at: getText(
      input.created_at || defaults.created_at,
      100
    ),

    updated_at: new Date().toISOString()
  };
}

// ============================================================
// SERIES: CREATE
// ============================================================

export async function createSeries(options = {}) {
  validateObject(options, 'Series options');

  const seriesName = validateSeriesName(
    options.seriesName || options.series_name
  );

  const seriesId = validateId(
    options.seriesId ||
    options.series_id ||
    seriesName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, ''),
    'Series ID'
  );

  const seriesDir = getSeriesDirectory(seriesId);
  const seriesFile = path.join(seriesDir, 'series.json');

  const existing = await readJson(seriesFile);

  if (existing) {
    throw new Error(
      `Series dengan ID "${seriesId}" sudah tersedia.`
    );
  }

  await ensureSeriesStructure(seriesId);

  const now = new Date().toISOString();

  const series = {
    series_id: seriesId,
    series_name: seriesName,
    voice_profile_id: `${seriesId}_narrator`,
    default_engine: DEFAULT_ENGINE,
    episodes: [],
    created_at: now,
    updated_at: now
  };

  const profile = createDefaultVoiceProfile(seriesId);

  try {
    await writeJson(
      path.join(seriesDir, 'voice_profile', 'voice_profile.json'),
      profile
    );

    await writeJson(seriesFile, series);

  } catch (error) {
    // Jangan menghapus folder jika proses penyimpanan gagal.
    // Folder mungkin sudah berisi data yang perlu diperiksa.
    throw error;
  }

  return {
    series,
    voiceProfile: profile
  };
}

// ============================================================
// SERIES: LIST
// ============================================================

export async function listSeries() {
  await ensureDirectory(PROJECTS_DIR);

  const entries = await fs.readdir(PROJECTS_DIR, {
    withFileTypes: true
  });

  const results = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;

    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(entry.name)) {
      continue;
    }

    const filePath = path.join(
      PROJECTS_DIR,
      entry.name,
      'series.json'
    );

    const series = await readJson(filePath);

    if (series && series.series_id === entry.name) {
      results.push(series);
    }
  }

  return results.sort((a, b) =>
    String(a.series_name).localeCompare(
      String(b.series_name)
    )
  );
}

// ============================================================
// SERIES: GET
// ============================================================

export async function getSeries(seriesId) {
  const id = validateId(seriesId, 'Series ID');

  const seriesDir = getSeriesDirectory(id);

  const series = await readJson(
    path.join(seriesDir, 'series.json')
  );

  if (!series || series.series_id !== id) {
    throw new Error('Series tidak ditemukan.');
  }

  const voiceProfile = await getVoiceProfile(id);

  return {
    series,
    voiceProfile
  };
}

// ============================================================
// SERIES: UPDATE
// ============================================================

export async function updateSeries(seriesId, changes = {}) {
  validateObject(changes, 'Series changes');

  const id = validateId(seriesId, 'Series ID');

  const seriesDir = getSeriesDirectory(id);
  const seriesFile = path.join(seriesDir, 'series.json');

  const series = await readJson(seriesFile);

  if (!series || series.series_id !== id) {
    throw new Error('Series tidak ditemukan.');
  }

  if (
    changes.seriesName !== undefined ||
    changes.series_name !== undefined
  ) {
    series.series_name = validateSeriesName(
      changes.seriesName || changes.series_name
    );
  }

  series.updated_at = new Date().toISOString();

  await writeJson(seriesFile, series);

  return series;
}

// ============================================================
// VOICE PROFILE: GET
// ============================================================

export async function getVoiceProfile(seriesId) {
  const id = validateId(seriesId, 'Series ID');

  const filePath = path.join(
    getSeriesDirectory(id),
    'voice_profile',
    'voice_profile.json'
  );

  const profile = await readJson(filePath);

  if (!profile) {
    throw new Error('Voice Profile series tidak ditemukan.');
  }

  return profile;
}

// ============================================================
// VOICE PROFILE: SAVE
// ============================================================

export async function saveVoiceProfile(seriesId, input = {}) {
  const id = validateId(seriesId, 'Series ID');

  validateObject(input, 'Voice Profile');

  const seriesDir = getSeriesDirectory(id);
  const seriesFile = path.join(seriesDir, 'series.json');
  const series = await readJson(seriesFile);

  if (!series || series.series_id !== id) {
    throw new Error('Series tidak ditemukan.');
  }

  const filePath = path.join(
    seriesDir,
    'voice_profile',
    'voice_profile.json'
  );

  const existingProfile = await readJson(filePath);

  // Partial update harus mempertahankan Voice ID dan identitas tersimpan.
  const mergedInput = {
    ...(existingProfile || {}),
    ...input,
    voice_id:
      input.voice_id ||
      input.voiceId ||
      existingProfile?.voice_id ||
      '',
    character: {
      ...(existingProfile?.character || {}),
      ...(input.character || {})
    },
    default_delivery: {
      ...(existingProfile?.default_delivery || {}),
      ...(input.default_delivery || {})
    }
  };

  const profile = normalizeVoiceProfile(id, mergedInput);

  await writeJson(filePath, profile);

  series.voice_profile_id = profile.profile_id;
  series.updated_at = new Date().toISOString();
  await writeJson(seriesFile, series);

  return profile;
}

// ============================================================
// EPISODE: SAVE
// ============================================================

export async function saveEpisode(seriesId, episodeId, data = {}) {
  const id = validateId(seriesId, 'Series ID');
  const episode = validateId(episodeId, 'Episode ID');

  validateObject(data, 'Episode data');

  const seriesDir = getSeriesDirectory(id);

  const series = await readJson(
    path.join(seriesDir, 'series.json')
  );

  if (!series || series.series_id !== id) {
    throw new Error('Series tidak ditemukan.');
  }

  const episodeDir = getEpisodeDirectory(id, episode);

  await Promise.all([
    ensureDirectory(episodeDir),
    ensureDirectory(path.join(episodeDir, 'audio'))
  ]);

  const now = new Date().toISOString();

  const metadataFile = path.join(
    episodeDir,
    'episode.json'
  );

  const previousMetadata = await readJson(metadataFile);

  const metadata = {
    episode_id: episode,
    series_id: id,
    title: getText(
      data.title || previousMetadata?.title || episode,
      300
    ),
    created_at: previousMetadata?.created_at || now,
    updated_at: now,
    has_script: Boolean(
      data.script !== undefined ||
      previousMetadata?.has_script
    ),
    has_cleaned_script: Boolean(
      data.cleanedScript !== undefined ||
      previousMetadata?.has_cleaned_script
    ),
    has_voice_style: Boolean(
      data.voiceStyle !== undefined ||
      previousMetadata?.has_voice_style
    ),
    audio_files: previousMetadata?.audio_files || []
  };

  const script = validateScript(data.script, 'Script');

  const cleanedScript = validateScript(
    data.cleanedScript,
    'Cleaned Script'
  );

  if (script !== null) {
    await writeText(
      path.join(episodeDir, 'script.txt'),
      script
    );
  }

  if (cleanedScript !== null) {
    await writeText(
      path.join(episodeDir, 'cleaned_script.txt'),
      cleanedScript
    );
  }

  if (data.voiceStyle !== undefined) {
    validateObject(data.voiceStyle, 'Voice Style');

    await writeJson(
      path.join(episodeDir, 'voice_style.json'),
      data.voiceStyle
    );
  }

  await writeJson(metadataFile, metadata);

  if (!series.episodes.includes(episode)) {
    series.episodes.push(episode);

    series.episodes.sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true })
    );
  }

  series.updated_at = now;

  await writeJson(
    path.join(seriesDir, 'series.json'),
    series
  );

  return metadata;
}

// ============================================================
// EPISODE: GET
// ============================================================

export async function getEpisode(seriesId, episodeId) {
  const id = validateId(seriesId, 'Series ID');
  const episode = validateId(episodeId, 'Episode ID');

  const episodeDir = getEpisodeDirectory(id, episode);

  const metadata = await readJson(
    path.join(episodeDir, 'episode.json')
  );

  if (!metadata) {
    throw new Error('Episode tidak ditemukan.');
  }

  const [script, cleanedScript, voiceStyle] =
    await Promise.all([
      fs.readFile(
        path.join(episodeDir, 'script.txt'),
        'utf8'
      ).catch(() => null),

      fs.readFile(
        path.join(episodeDir, 'cleaned_script.txt'),
        'utf8'
      ).catch(() => null),

      readJson(
        path.join(episodeDir, 'voice_style.json')
      )
    ]);

  return {
    metadata,
    script,
    cleanedScript,
    voiceStyle
  };
}

// ============================================================
// EPISODE AUDIO: SAVE
// ============================================================

export async function saveEpisodeAudio(
  seriesId,
  episodeId,
  audioBuffer,
  options = {}
) {
  const id = validateId(seriesId, 'Series ID');
  const episode = validateId(episodeId, 'Episode ID');

  if (!Buffer.isBuffer(audioBuffer) || audioBuffer.length === 0) {
    throw new Error('Data audio tidak valid.');
  }

  const episodeDir = getEpisodeDirectory(id, episode);

  const metadataFile = path.join(
    episodeDir,
    'episode.json'
  );

  const metadata = await readJson(metadataFile);

  if (!metadata) {
    throw new Error(
      'Simpan data episode terlebih dahulu sebelum menyimpan audio.'
    );
  }

  const audioDir = path.join(episodeDir, 'audio');

  await ensureDirectory(audioDir);

  const fileName = getText(
    options.fileName || 'Full_VO.wav',
    100
  );

  if (!/^[a-zA-Z0-9_-]+\.wav$/i.test(fileName)) {
    throw new Error('Nama file audio tidak valid.');
  }

  const filePath = path.join(audioDir, fileName);

  const temporaryPath =
    `${filePath}.${randomUUID()}.tmp`;

  try {
    await fs.writeFile(temporaryPath, audioBuffer);
    await fs.rename(temporaryPath, filePath);
  } catch (error) {
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }

  const audioInfo = {
    file_name: fileName,
    mime_type: getText(options.mimeType || 'audio/wav', 100),
    size_bytes: audioBuffer.length,
    voice_id: getText(options.voiceId, 100),
    language: getText(options.language, 50),
    created_at: new Date().toISOString()
  };

  const existing = metadata.audio_files || [];

  metadata.audio_files = [
    ...existing.filter(item => item.file_name !== fileName),
    audioInfo
  ];

  metadata.updated_at = new Date().toISOString();

  await writeJson(metadataFile, metadata);

  return {
    filePath,
    audioInfo
  };
}

// ============================================================
// EPISODE HISTORY
// ============================================================

export async function saveEpisodeHistory(
  seriesId,
  episodeId,
  entry = {}
) {
  const id = validateId(seriesId, 'Series ID');
  const episode = validateId(episodeId, 'Episode ID');

  validateObject(entry, 'History entry');

  const historyDir = path.join(
    getSeriesDirectory(id),
    'history'
  );

  await ensureDirectory(historyDir);

  const historyFile = path.join(
    historyDir,
    `${episode}.json`
  );

  const history = await readJson(historyFile) || [];

  if (!Array.isArray(history)) {
    throw new Error('Format riwayat episode tidak valid.');
  }

  const record = {
    history_id: randomUUID(),
    episode_id: episode,
    action: getText(entry.action || 'updated', 100),
    details: entry.details &&
      typeof entry.details === 'object'
        ? entry.details
        : {},
    created_at: new Date().toISOString()
  };

  history.push(record);

  // Batasi riwayat agar file tidak terus membesar.
  const limitedHistory = history.slice(-500);

  await writeJson(historyFile, limitedHistory);

  return record;
}

// ============================================================
// STORAGE INFORMATION
// ============================================================

export function getSeriesStorageInfo() {
  return {
    root: PROJECT_ROOT,
    projectsDirectory: PROJECTS_DIR,
    storage: 'local-json',
    engine: DEFAULT_ENGINE
  };
}
