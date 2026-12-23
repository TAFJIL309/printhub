import { NextResponse } from 'next/server';

const DESKTOP_LATEST_VERSION = '1.2.2';

export async function GET() {
  return NextResponse.json(
    {
      appVersion: DESKTOP_LATEST_VERSION,
      minVersion: '1.0.0',
      webBuildId: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || 'dev',
      releaseUrl: 'https://github.com/TAFJIL309/printhub/releases/latest',
      installerUrl:
        'https://github.com/TAFJIL309/printhub/releases/download/v1.2.2/PRINT-HUB-ERP-Setup-1.2.2.exe',
      portableUrl:
        'https://github.com/TAFJIL309/printhub/releases/download/v1.2.2/PRINT-HUB-ERP-Portable-1.2.2.exe',
      notes: 'Compressed EXE, built-in Offline Quick Bill & Flex Calculator (works day-1 with zero internet), Clear Stale Cache menu, and sw.js v10 fix.',
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
