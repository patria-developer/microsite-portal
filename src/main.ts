import { adminOrigin } from "./config";
import { startServer } from "./server";

try {
  const portal = await startServer(process.env);
  console.log(`Microsite Portal is listening on port ${portal.port}. Admin: ${adminOrigin(portal.config)}`);
  const stop = async () => {
    await portal.stop();
    process.exit(0);
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
