import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

// Los encabezados viven en el netlify.toml de la raíz del repo y las
// páginas estáticas en public/. Esta prueba evita que un refactor los
// borre o vuelva a meter scripts en línea que la CSP bloquearía.
const leer = (ruta) => readFileSync(new URL(ruta, import.meta.url), 'utf8')
const netlifyToml = leer('../../netlify.toml')

function directiva(csp, nombre) {
  return csp
    .split(';')
    .map((parte) => parte.trim())
    .find((parte) => parte.startsWith(`${nombre} `))
}

describe('encabezados de seguridad (netlify.toml)', () => {
  it('declara el bloque [[headers]] para todo el sitio', () => {
    expect(netlifyToml).toContain('[[headers]]')
    expect(netlifyToml).toContain('for = "/*"')
  })

  it('incluye los encabezados pedidos', () => {
    expect(netlifyToml).toContain('X-Content-Type-Options = "nosniff"')
    expect(netlifyToml).toContain(
      'Referrer-Policy = "strict-origin-when-cross-origin"',
    )
    expect(netlifyToml).toContain('X-Frame-Options = "DENY"')
    expect(netlifyToml).toContain(
      'Permissions-Policy = "camera=(), microphone=(), geolocation=()"',
    )
  })

  it('la CSP no permite scripts en línea ni eval', () => {
    const csp = netlifyToml.match(/Content-Security-Policy = "([^"]+)"/)?.[1]
    expect(csp).toBeTruthy()
    const scriptSrc = directiva(csp, 'script-src')
    expect(scriptSrc).toContain("'self'")
    expect(scriptSrc).toContain('https://accounts.google.com')
    expect(scriptSrc).not.toContain("'unsafe-inline'")
    expect(scriptSrc).not.toContain("'unsafe-eval'")
    expect(directiva(csp, 'frame-ancestors')).toBe("frame-ancestors 'none'")
    expect(directiva(csp, 'object-src')).toBe("object-src 'none'")
  })

  it('la CSP permite los orígenes externos que la app carga', () => {
    const csp = netlifyToml.match(/Content-Security-Policy = "([^"]+)"/)?.[1]
    expect(directiva(csp, 'style-src')).toContain(
      'https://fonts.googleapis.com',
    )
    expect(directiva(csp, 'font-src')).toContain('https://fonts.gstatic.com')
    expect(directiva(csp, 'img-src')).toContain('https://flagcdn.com')
    expect(directiva(csp, 'connect-src')).toContain(
      'https://*.ingest.sentry.io',
    )
    expect(directiva(csp, 'frame-src')).toContain(
      'https://accounts.google.com',
    )
  })
})

describe('páginas estáticas sin scripts en línea', () => {
  it.each(['embudo', 'eliminar-cuenta'])(
    '%s.html carga su script desde un archivo externo',
    (nombre) => {
      const html = leer(`../public/${nombre}.html`)
      expect(html).toContain(`<script src="${nombre}.js" defer></script>`)
      expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/)
      expect(leer(`../public/${nombre}.js`).length).toBeGreaterThan(0)
    },
  )
})
