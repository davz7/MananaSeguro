// Reglas de redacción compartidas por el backend (netlify/functions) y
// el frontend (CreditRoot). Este módulo no debe importar dependencias de
// Node (p. ej. 'crypto'): debe ser portable a ambos entornos.

export const REDACTED = '[REDACTED]'

// Campos que contienen material criptográfico o credenciales.
// Misma regla que SECRET_KEY_PATTERN en el logger.
export const SECRET_KEY_PATTERN =
  /(seed|secret|private|passw|passphrase|mnemonic|credential|authorization|bearer|signature|datakey|data_key|ciphertext|plaintext|token|xdr)/i

// Semilla secreta de Stellar: 56 caracteres base32, "S" seguida de A-D.
export const STELLAR_SEED_PATTERN = /\bS[A-D][A-Z2-7]{54}\b/

/**
 * Sanea una cadena suelta: si contiene una semilla con forma válida,
 * se descarta entera (misma regla que sanitizeString en logger.js).
 */
export function sanitizeString(value) {
  return STELLAR_SEED_PATTERN.test(value) ? REDACTED : value
}

/**
 * Indica si una clave (nombre de campo) contiene material
 * criptográfico o credenciales.
 */
export function isSecretKey(key) {
  return SECRET_KEY_PATTERN.test(key)
}
