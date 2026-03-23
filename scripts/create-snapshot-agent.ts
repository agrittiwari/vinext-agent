import { Daytona, Image } from '@daytonaio/sdk';

const apiKey = process.env.DAYTONA_API_KEY;
const organizationId = process.env.DAYTONA_ORG_ID;
const apiUrl = process.env.DAYTONA_API_URL || 'https://app.daytona.io/api';

if (!apiKey) {
  console.error('Set DAYTONA_API_KEY');
  process.exit(1);
}

async function main() {
  const snapshotName = process.env.DAYTONA_SNAPSHOT_NAME || 'pdf-edit';

  const image = Image.base('mcr.microsoft.com/playwright:v1.43.0-focal')
    .runCommands(
      'apt-get update && apt-get install -y python3 python3-pip libcairo2 libpango-1.0-0 libpangocairo-1.0-0 libpangoft2-1.0-0 libffi-dev libssl-dev libjpeg-dev zlib1g-dev libmagic1 fonts-dejavu fonts-liberation unzip curl',
      'python3 -m pip install --no-cache-dir --upgrade pip',
      'python3 -m pip install --no-cache-dir reportlab weasyprint pdfplumber pypdf pillow',
      'npm install -g pnpm@9',
      // Install Deno
      'curl -fsSL https://deno.land/install.sh | sh',
      'export DENO_INSTALL="/root/.deno"',
      'export PATH="$DENO_INSTALL/bin:$PATH"',
    )
    .addLocalDir('./pdf-generator', '/home/daytona/skills/pdf-generator')
    .workdir('/home/daytona');

  const daytona = new Daytona({ apiKey, organizationId, apiUrl });
  console.log(`Creating snapshot ${snapshotName} with PDF toolchain and Deno...`);

  const snap = await daytona.snapshot.create(
    {
      name: snapshotName,
      image,
      resources: { cpu: 1, memory: 1, disk: 2 },
    },
    { onLogs: (chunk) => process.stdout.write(chunk) }
  );

  console.log(`\nSnapshot state: ${snap.state} (id: ${snap.id})`);
}

main().catch((err) => {
  console.error('Snapshot creation failed:', err);
  process.exit(1);
});