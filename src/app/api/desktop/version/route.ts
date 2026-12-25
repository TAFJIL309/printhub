import { NextResponse } from 'next/server';

const DESKTOP_LATEST_VERSION = '1.2.4';

export async function GET() {
  return NextResponse.json(
    {
      appVersion: DESKTOP_LATEST_VERSION,
      minVersion: '1.0.0',
      webBuildId: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || 'dev',
      releaseUrl: 'https://github.com/TAFJIL309/printhub/releases/latest',
      installerUrl:
        'https://github.com/TAFJIL309/printhub/releases/download/v1.2.4/PRINT-HUB-ERP-Setup-1.2.4.exe',
      portableUrl:
        'https://github.com/TAFJIL309/printhub/releases/download/v1.2.4/PRINT-HUB-ERP-Portable-1.2.4.exe',
      notes: 'Proper desktop window (no browser menu bar), DPAPI encrypted persistent login, branded splash screen, and simple Day/Dark mode.',
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
