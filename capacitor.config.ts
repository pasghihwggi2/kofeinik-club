import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'by.kofeinik.club.beta',
  appName: 'Кофейник БЕТА',
  webDir: 'www',
  server: {
    url: 'https://kofeinik-club-pavelderevianko2013-1974.vercel.app/',
    cleartext: false,
    allowNavigation: [
      'kofeinik-club-pavelderevianko2013-1974.vercel.app'
    ]
  }
};

export default config;
