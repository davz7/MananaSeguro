import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ApiError, normalizarError } from '../lib/api'
import { EstadoError } from './EstadoError'
import i18n from '../i18n/index.js'

const red = (code) => new ApiError({ status: 0, code, message: 'x' })

function estado(contenedor) {
  return contenedor.querySelector('[data-estado-error]')?.getAttribute('data-estado-error')
}

describe('EstadoError — un estado definido por cada falla de red', () => {
  it.each([
    ['sin conexión', red('NETWORK_OFFLINE'), 'sinConexion'],
    ['tiempo agotado', red('NETWORK_TIMEOUT'), 'tiempoAgotado'],
    ['error del servidor', normalizarError(500, null), 'servidor'],
  ])('%s', (_n, error, tipo) => {
    const { container } = render(<EstadoError error={error} />)
    expect(estado(container)).toBe(tipo)
    expect(screen.getByText(i18n.t(`estadoError.${tipo}.titulo`))).toBeTruthy()
    expect(screen.getByText(i18n.t(`estadoError.${tipo}.descripcion`))).toBeTruthy()
  })

  it('error de negocio → mensaje simple', () => {
    const { container } = render(<EstadoError error={normalizarError(400, { error: 'Monto mínimo: $40 MXN' })} />)
    expect(estado(container)).toBe('negocio')
    expect(screen.getByText(/Monto mínimo: \$40 MXN/)).toBeTruthy()
  })

  it('el botón Reintentar llama al callback', () => {
    const onReintentar = vi.fn()
    render(<EstadoError error={red('NETWORK_OFFLINE')} onReintentar={onReintentar} />)
    fireEvent.click(screen.getByRole('button', { name: i18n.t('estadoError.reintentar') }))
    expect(onReintentar).toHaveBeenCalledTimes(1)
  })

  it('muestra el ID para soporte si el backend lo mandó', () => {
    render(<EstadoError error={normalizarError(500, { error: 'x', requestId: 'req-123' })} />)
    expect(screen.getByText(/req-123/)).toBeTruthy()
  })

  it('sin error no pinta nada', () => {
    const { container } = render(<EstadoError error={null} />)
    expect(container.innerHTML).toBe('')
  })
})
