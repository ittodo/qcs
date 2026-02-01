import { dbExists, openDatabase } from "./db";
import type { Database } from "bun:sqlite";

export type EmbedOptions = {
  provider?: string;
  model?: string;
  dimension?: number;
  dryRun?: boolean;
  limit?: number;
  batchSize?: number;
};

export type EmbedResult = {
  provider: string;
  model: string;
  dimension: number;
  totalCandidates: number;
  embedded: number;
  skipped: number;
  dryRun: boolean;
  message?: string;
};

type ActiveProvider = {
  kind: "active";
  name: string;
  model: string;
  dimension: number;
  embed: (inputs: string[]) => Promise<Float32Array[]>;
};

type DisabledProvider = {
  kind: "disabled";
  name: string;
  model: string;
  dimension: number;
  reason: string;
};

type EmbeddingProvider = ActiveProvider | DisabledProvider;

const DEFAULT_BATCH_SIZE = 32;

export async function embedIndex(options: EmbedOptions = {}): Promise<EmbedResult> {
  if (!dbExists()) {
    throw new Error("No index found. Run `qcs add` first.");
  }

  const provider = resolveEmbeddingProvider(options);
  const db = openDatabase();
  const candidates = selectEmbeddingCandidates(
    db,
    provider.model,
    options.limit
  );

  if (provider.kind === "disabled") {
    return {
      provider: provider.name,
      model: provider.model,
      dimension: provider.dimension,
      totalCandidates: candidates.length,
      embedded: 0,
      skipped: candidates.length,
      dryRun: Boolean(options.dryRun),
      message: provider.reason,
    };
  }

  if (options.dryRun) {
    return {
      provider: provider.name,
      model: provider.model,
      dimension: provider.dimension,
      totalCandidates: candidates.length,
      embedded: 0,
      skipped: candidates.length,
      dryRun: true,
    };
  }

  const insert = db.prepare(
    `INSERT INTO content_vectors (
      symbol_id,
      content_hash,
      model,
      dimension,
      embedding,
      created_at
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(symbol_id, model) DO UPDATE SET
      content_hash = excluded.content_hash,
      dimension = excluded.dimension,
      embedding = excluded.embedding,
      created_at = excluded.created_at`
  );

  const now = new Date().toISOString();
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  let embedded = 0;

  for (let i = 0; i < candidates.length; i += batchSize) {
    const batch = candidates.slice(i, i + batchSize);
    const inputs = batch.map((item) => item.content);
    const vectors = await provider.embed(inputs);

    if (vectors.length !== batch.length) {
      throw new Error(
        `Embedding provider returned ${vectors.length} vectors for ${batch.length} inputs.`
      );
    }

    db.transaction(() => {
      for (let idx = 0; idx < batch.length; idx += 1) {
        const candidate = batch[idx];
        const vector = vectors[idx];
        insert.run(
          candidate.symbolId,
          candidate.contentHash,
          provider.model,
          provider.dimension,
          toBlob(vector),
          now
        );
        embedded += 1;
      }
    })();
  }

  return {
    provider: provider.name,
    model: provider.model,
    dimension: provider.dimension,
    totalCandidates: candidates.length,
    embedded,
    skipped: candidates.length - embedded,
    dryRun: false,
  };
}

type EmbeddingCandidate = {
  symbolId: number;
  content: string;
  contentHash: string;
};

function selectEmbeddingCandidates(
  db: Database,
  model: string,
  limit?: number
): EmbeddingCandidate[] {
  const baseSql =
    "SELECT s.id as symbolId, s.content as content, s.content_hash as contentHash " +
    "FROM code_symbols s " +
    "LEFT JOIN content_vectors v " +
    "ON v.symbol_id = s.id AND v.model = ? " +
    "WHERE v.id IS NULL OR v.content_hash != s.content_hash " +
    "ORDER BY s.id";

  if (limit && limit > 0) {
    return db
      .query(`${baseSql} LIMIT ?`)
      .all(model, limit) as EmbeddingCandidate[];
  }

  return db.query(baseSql).all(model) as EmbeddingCandidate[];
}

function resolveEmbeddingProvider(options: EmbedOptions): EmbeddingProvider {
  const providerName = (
    options.provider ??
    process.env.QCS_EMBED_PROVIDER ??
    "disabled"
  ).toLowerCase();

  if (providerName === "mock") {
    const dimension =
      options.dimension ??
      readNumberEnv("QCS_EMBED_DIM") ??
      128;
    const model =
      options.model ??
      process.env.QCS_EMBED_MODEL ??
      `mock-${dimension}`;

    return {
      kind: "active",
      name: "mock",
      model,
      dimension,
      embed: async (inputs: string[]) =>
        inputs.map((input) => mockEmbed(input, dimension)),
    };
  }

  const model = options.model ?? process.env.QCS_EMBED_MODEL ?? "unknown";
  const dimension = options.dimension ?? readNumberEnv("QCS_EMBED_DIM") ?? 0;

  return {
    kind: "disabled",
    name: providerName,
    model,
    dimension,
    reason:
      "No embedding provider configured. Set QCS_EMBED_PROVIDER or use --provider.",
  };
}

function readNumberEnv(key: string): number | undefined {
  const raw = process.env[key];
  if (!raw) {
    return undefined;
  }
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

function toBlob(vector: Float32Array): Buffer {
  const slice = vector.buffer.slice(
    vector.byteOffset,
    vector.byteOffset + vector.byteLength
  );
  return Buffer.from(slice);
}

function mockEmbed(input: string, dimension: number): Float32Array {
  const seed = hashToSeed(input);
  let state = seed;
  const output = new Float32Array(dimension);
  for (let i = 0; i < dimension; i += 1) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    output[i] = ((state >>> 0) % 1000) / 500 - 1;
  }
  return output;
}

function hashToSeed(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
