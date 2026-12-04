// Starts the studio: node server/src/main.ts
import { createStudio } from './app.ts';
import { studioHome } from './config.ts';
import { existingStudio, lockStudio, openStudio, rememberPort, studioUrl } from './launch.ts';

const portable = process.argv.includes('--portable');
const home = studioHome();
const requestedPort = Number(process.env.STUDIO_PORT ?? 4317);

async function listen(port: number) {
  const studio = await createStudio({ home, port, nameNotes: true });
  try {
    studio.config.port = await studio.listen();
    return studio;
  } catch (error) {
    await studio.close();
    throw error;
  }
}

async function start() {
  const lock = lockStudio(home);
  let running: Awaited<ReturnType<typeof listen>> | undefined;
  let keepLock = false;
  try {
    const existing = await existingStudio(home, requestedPort, !lock);
    if (existing !== null) {
      console.log(`Content Studio is already running at ${studioUrl(existing)}`);
      if (portable) openStudio(existing);
      return;
    }
    if (!lock) throw new Error(`Another Content Studio is using ${home}. Use its launcher window to stop it before starting again.`);

    try {
      running = await listen(requestedPort);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
      if (!portable) {
        throw new Error(`Port ${requestedPort} is in use. Set STUDIO_PORT to a free port or close the app using that port.`);
      }
      console.log(`Port ${requestedPort} is in use. Using another local port.`);
      running = await listen(0);
    }

    const port = running.port();
    rememberPort(home, port);
    console.log(`Content Studio is running at ${studioUrl(port)}`);
    console.log(`Data: ${home}`);
    if (portable) {
      openStudio(port);
      if (process.stdin.isTTY) console.log('Press Enter here to stop Content Studio.');
    }

    let closing = false;
    const studio = running;
    const stop = () => {
      if (closing) return;
      closing = true;
      void studio.close().finally(() => lock.close()).then(() => process.exit(0), (error) => {
        console.error(error);
        process.exit(1);
      });
    };
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, stop);
    if (portable && process.stdin.isTTY) process.stdin.once('data', stop);
    keepLock = true;
  } catch (error) {
    if (running) await running.close();
    throw error;
  } finally {
    if (!keepLock) lock?.close();
  }
}

try {
  await start();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
