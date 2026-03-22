import { Daytona, Image } from '@daytonaio/sdk';

const apiKey = process.env.DAYTONA_API_KEY;
const organizationId = process.env.DAYTONA_ORG_ID;
const apiUrl = process.env.DAYTONA_API_URL || 'https://app.daytona.io/api';

if (!apiKey || !organizationId) {
  console.error('Set DAYTONA_API_KEY and DAYTONA_ORG_ID');
  process.exit(1);
}

async function main() {
  const snapshotName = process.env.DAYTONA_SNAPSHOT_NAME_FULL || 'pdf-renderer-full';

  const dfCommands = [
    'RUN apt-get update && apt-get install -y python3 python3-pip libcairo2 libpango-1.0-0 libpangocairo-1.0-0 libpangoft2-1.0-0 libffi-dev libssl-dev libjpeg-dev zlib1g-dev libmagic1 fonts-dejavu fonts-liberation',
    'RUN python3 -m pip install --no-cache-dir --upgrade pip',
    'RUN python3 -m pip install --no-cache-dir reportlab weasyprint pdfplumber pypdf pillow',
    'RUN npm install -g pnpm@9',
  ];

  const image = Image.base('mcr.microsoft.com/playwright:v1.43.0-focal')
    .dockerfileCommands(dfCommands)
    .workdir('/home/daytona');

  const daytona = new Daytona({ apiKey, organizationId, apiUrl });
  console.log(`Creating snapshot ${snapshotName} with rich PDF toolchain...`);

  const snap = await daytona.snapshot.create(
    {
      name: snapshotName,
      image,
      resources: { cpu: 4, memory: 8, disk: 10 },
    },
    { onLogs: (chunk) => process.stdout.write(chunk) }
  );

  console.log(`\nSnapshot state: ${snap.state} (id: ${snap.id})`);
}

main().catch((err) => {
  console.error('Snapshot creation failed:', err);
  process.exit(1);
});
