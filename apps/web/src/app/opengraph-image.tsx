import { ImageResponse } from 'next/og';

export const alt = 'Carte et Cadeaux — la carte de fidélité digitale des commerces de proximité';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

/** Image de partage (Open Graph) generee aux couleurs de la charte. */
export default function OgImage() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: '#FAF5E9', padding: 64, fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', flex: 1 }}>
          <div style={{ display: 'flex', fontSize: 30, fontWeight: 800, color: '#E45906', letterSpacing: 4 }}>CARTE &amp; CADEAUX</div>
          <div style={{ display: 'flex', fontSize: 66, fontWeight: 800, color: '#0B5743', lineHeight: 1.08, maxWidth: 640 }}>La carte de fidélité digitale de vos commerces</div>
          <div style={{ display: 'flex', fontSize: 28, color: '#4F625B' }}>QR code · sans application · prête en quelques minutes</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', width: 380, height: 500, borderRadius: 36, background: '#0B5743', padding: 36, color: 'white', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', flexDirection: 'column' }}><div style={{ fontSize: 20, opacity: 0.8, letterSpacing: 3 }}>CARTE DE FIDÉLITÉ</div><div style={{ fontSize: 40, fontWeight: 800 }}>Café du Port</div></div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
            {Array.from({ length: 10 }, (_, i) => <div key={i} style={{ width: 50, height: 50, borderRadius: 25, background: i < 7 ? '#E45906' : 'transparent', border: '3px solid white' }} />)}
          </div>
          <div style={{ display: 'flex', fontSize: 30, fontWeight: 800 }}>7 / 10 · un café offert</div>
        </div>
      </div>
    ),
    size,
  );
}
