const DEFAULT_TTL_MS = 5 * 60 * 1000;

type CacheEntry<T> = {
	value: T;
	expiresAt: number;
	cachedAt: string;
};

let firmListCache: CacheEntry<unknown> | null = null;

function getTtlMs(): number {
	const raw = process.env.FIRM_LIST_CACHE_TTL_MS;
	if (!raw) return DEFAULT_TTL_MS;
	const parsed = Number(raw);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TTL_MS;
}

export type FirmListCacheMeta = {
	cached: boolean;
	cachedAt: string | null;
};

export function getFirmListFromCache<T>(): { data: T; meta: FirmListCacheMeta } | null {
	if (!firmListCache || Date.now() > firmListCache.expiresAt) {
		firmListCache = null;
		return null;
	}

	return {
		data: firmListCache.value as T,
		meta: {
			cached: true,
			cachedAt: firmListCache.cachedAt,
		},
	};
}

export function setFirmListCache<T>(data: T): void {
	const cachedAt = new Date().toISOString();
	firmListCache = {
		value: data,
		expiresAt: Date.now() + getTtlMs(),
		cachedAt,
	};
}

export function invalidateFirmListCache(): void {
	firmListCache = null;
}
