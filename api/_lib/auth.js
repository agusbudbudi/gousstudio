// CMS session check: the cms_token cookie set by api/cms/auth.js must match CMS_PASSWORD.
export function getCmsToken(req) {
  const cookies = (req.headers.cookie || "").split(";");
  for (const cookie of cookies) {
    const [name, ...rest] = cookie.trim().split("=");
    if (name === "cms_token") return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function isCmsAuthed(req) {
  const { CMS_PASSWORD } = process.env;
  return Boolean(CMS_PASSWORD) && getCmsToken(req) === CMS_PASSWORD;
}
