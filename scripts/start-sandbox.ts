import { Daytona } from '@daytonaio/sdk';

const apiKey = process.env.DAYTONA_API_KEY;
const baseUrl = process.env.DAYTONA_API_URL || 'https://app.daytona.io/api';
const organizationId = process.env.DAYTONA_ORG_ID;
const snapshot = process.env.DAYTONA_SNAPSHOT_NAME || 'pdf-renderer-playwright';

if (!apiKey || !organizationId) {
  console.error('Set DAYTONA_API_KEY and DAYTONA_ORG_ID');
  process.exit(1);
}

async function main() {
  const daytona = new Daytona({ apiKey, baseUrl, organizationId });
  console.log(`Creating sandbox from snapshot ${snapshot}...`);
  const sb = await daytona.create({ snapshot, projectName: 'pdf-renderer' });
  console.log(`Sandbox created: ${sb.id}`);
  console.log(`Toolbox proxy: ${sb.toolboxProxyUrl}`);
  console.log('Run git clone + pnpm install + pnpm --filter pdf-maker start:server inside this sandbox.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
