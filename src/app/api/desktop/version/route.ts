import { NextResponse } from 'next/server';

const DESKTOP_LATEST_VERSION = '1.2.3';

export async function GET() {
  return NextResponse.json(
    {
      appVersion: DESKTOP_LATEST_VERSION,
      minVersion: '1.0.0',
      webBuildId: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || 'dev',
      releaseUrl: 'https://github.com/TAFJIL309/printhub/releases/latest',
      installerUrl:
        'https://github.com/TAFJIL309/printhub/releases/download/v1.2.3/PRINT-HUB-ERP-Setup-1.2.3.exe',
      portableUrl:
        'https://github.com/TAFJIL309/printhub/releases/download/v1.2.3/PRINT-HUB-ERP-Portable-1.2.3.exe',
      notes: 'Clean online-only EXE: keeps Google OAuth helper domains inside Electron window, persistent login, and zero offline fallback clutter.',
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
