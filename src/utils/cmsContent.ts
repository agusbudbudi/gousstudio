// CMS content lists served by /api/cms/content (portfolio, pricelists, services, fastwork).
export type CmsResource = "portfolio" | "pricelists" | "services" | "fastwork";

/** All rows of a CMS list (hidden ones included). Pricelist rows embed `service`. */
export async function fetchCmsContent<T = any>(resource: CmsResource, params: Record<string, string> = {}): Promise<T[]> {
  const query = new URLSearchParams({ resource, ...params });
  const res = await fetch(`/api/cms/content?${query}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message || `Gagal memuat ${resource}`);
  return (body.data as T[]) || [];
}

/** Endpoint that saves (replaces) a whole CMS list: POST { data }. */
export const cmsContentSaveUrl = (resource: CmsResource) => `/api/cms/content?resource=${resource}`;
