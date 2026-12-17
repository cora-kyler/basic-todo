import { createRemoteJWKSet, jwtVerify } from 'jose'

interface Env {
  LIST: R2Bucket
  ASSETS: Fetcher
  ACCESS_TEAM?: string
  ACCESS_AUD?: string
  OWNER_EMAIL?: string
  LOCAL_DEVELOPMENT?: string
}

const key = 'todo.md'
const maxBytes = 1024 * 1024
const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>()

async function isOwner(request: Request, env: Env) {
  const { hostname } = new URL(request.url)
  if (env.LOCAL_DEVELOPMENT === '1' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname)) {
    return true
  }
  const { ACCESS_TEAM, ACCESS_AUD, OWNER_EMAIL } = env
  const jwt = request.headers.get('Cf-Access-Jwt-Assertion')
  if (!jwt || !ACCESS_TEAM || !ACCESS_AUD || !OWNER_EMAIL || !/^[a-z0-9-]+$/i.test(ACCESS_TEAM)) {
    return false
  }
  const issuer = 'https://' + ACCESS_TEAM + '.cloudflareaccess.com'
  let keys = keySets.get(issuer)
  if (!keys) {
    keys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer))
    keySets.set(issuer, keys)
  }
  try {
    const { payload } = await jwtVerify(jwt, keys, {
      issuer,
      audience: ACCESS_AUD,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'email'],
    })
    return (
      typeof payload.email === 'string' && payload.email.toLowerCase() === OWNER_EMAIL.toLowerCase()
    )
  } catch {
    return false
  }
}

function error(status: number, message: string) {
  return new Response(message, { status })
}

async function documentRequest(request: Request, bucket: R2Bucket) {
  if (request.method === 'GET') {
    const object = await bucket.get(key)
    if (!object) return new Response(null, { status: 204 })
    return new Response(object.body, {
      headers: { 'Content-Type': 'text/markdown; charset=utf-8', ETag: object.httpEtag },
    })
  }
  if (request.method !== 'PUT') return error(405, 'GET or PUT required')
  const origin = request.headers.get('Origin')
  if (origin && origin !== new URL(request.url).origin) return error(403, 'Cross-origin write')
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'text/markdown') {
    return error(415, 'Markdown required')
  }
  const etag = request.headers.get('If-Match')
  const create = request.headers.get('If-None-Match')
  if (etag === null && create === null) return error(428, 'Version required')
  if (create !== null ? create !== '*' || etag !== null : !/^"[a-f0-9]{32}"$/.test(etag!)) {
    return error(400, 'Invalid document version')
  }
  const length = request.headers.get('Content-Length')
  if (length !== null && Number(length) > maxBytes) return error(413, 'File too large')
  const body = await request.arrayBuffer()
  if (body.byteLength > maxBytes) return error(413, 'File too large')
  // Both creation and replacement are atomic. A separate head() check would race another tab.
  const saved = await bucket.put(key, body, {
    onlyIf: etag ? { etagMatches: etag.slice(1, -1) } : { etagDoesNotMatch: '*' },
    httpMetadata: { contentType: 'text/markdown; charset=utf-8' },
  })
  if (!saved) return error(412, 'A newer copy exists')
  return new Response(null, { status: 204, headers: { ETag: saved.httpEtag } })
}

export default {
  async fetch(request, env) {
    let response: Response
    try {
      if (!(await isOwner(request, env))) {
        response = error(403, 'Private checklist. Sign in with Cloudflare Access.')
      } else if (new URL(request.url).pathname === '/api/document') {
        response = await documentRequest(request, env.LIST)
      } else {
        response = await env.ASSETS.fetch(request)
      }
    } catch {
      response = error(503, 'Storage temporarily unavailable')
    }
    const result = new Response(response.body, response)
    result.headers.set('Cache-Control', 'private, no-store')
    result.headers.set('X-Content-Type-Options', 'nosniff')
    result.headers.set('Referrer-Policy', 'no-referrer')
    result.headers.set(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    )
    return result
  },
} satisfies ExportedHandler<Env>
