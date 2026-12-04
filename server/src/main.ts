// Starts the studio: node server/src/main.ts
import { createStudio } from './app.ts';

const studio = await createStudio({ nameNotes: true });
try {
  const port = await studio.listen();
  console.log(`Content Studio is running at http://127.0.0.1:${port}`);
  console.log(`Data: ${studio.config.home}`);
} catch (error) {
  if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') {
    console.error(`Port ${studio.config.port} is in use. Is the studio already running? Set STUDIO_PORT to use another.`);
    process.exit(1);
  }
  throw error;
}

let closing = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (closing) process.exit(1);
    closing = true;
    void studio.close().then(() => process.exit(0));
  });
}
