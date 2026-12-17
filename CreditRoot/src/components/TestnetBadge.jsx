import { config } from '../config'

export function TestnetBadge() {
  if (!config.esTestnet) return null
  return (
    <div
      role="status"
      style={{
        position: 'fixed',
        left: '50%',
        bottom: '10px',
        transform: 'translateX(-50%)',
        zIndex: 9999,
        background: '#CC6A10',
        color: '#fff',
        padding: '6px 14px',
        borderRadius: '999px',
        fontSize: '12px',
        fontWeight: 600,
        whiteSpace: 'nowrap',
        pointerEvents: 'none',
        boxShadow: '0 2px 8px rgba(0,0,0,0.4)',
      }}
    >
      Ambiente de prueba · Test environment · Stellar testnet
    </div>
  )
}
