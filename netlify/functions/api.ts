import serverless from 'serverless-http';
import { createApp } from '../../src/server/app.ts';
import { ensureDatabaseInitialized } from '../../src/server/database/db.ts';

const app = createApp();
const serverlessHandler = serverless(app);

export const handler = async (
  event: Parameters<typeof serverlessHandler>[0],
  context: Parameters<typeof serverlessHandler>[1],
) => {
  await ensureDatabaseInitialized();
  return serverlessHandler(event, context);
};
