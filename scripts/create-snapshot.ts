import { Daytona, Image } from '@daytonaio/sdk';

const apiKey = process.env.DAYTONA_API_KEY;
const baseUrl = process.env.DAYTONA_API_URL || 'https://app.daytona.io/api';
const organizationId = process.env.DAYTONA_ORG_ID;

if (!apiKey || !organizationId) {
  console.error('Set DAYTONA_API_KEY and DAYTONA_ORG_ID');
  process.exit(1);
}

async function main() {
  const daytona = new Daytona({ apiKey, baseUrl, organizationId });
  const snapshotName = process.env.DAYTONA_SNAPSHOT_NAME || 'pdf-renderer-playwright';

  const image = Image.base('mcr.microsoft.com/playwright:v1.43.0-focal');

  console.log(`Creating snapshot ${snapshotName} from ${image}`);
  const snap = await daytona.snapshot.create(
    { name: snapshotName, image, resources: { cpu: 2, memory: 4, disk: 8 } },
    { onLogs: (chunk) => process.stdout.write(chunk) }
  );

  console.log(`\nSnapshot state: ${snap.state} (id: ${snap.id})`);
}

main().catch((err) => {
  console.error('Snapshot creation failed:', err);
  process.exit(1);
});
