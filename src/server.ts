import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express, {NextFunction, Request, Response} from 'express';
import {join} from 'node:path';
import {SMD_SESSION_COOKIE, SmdAccountVaultStore} from './server-account';

const browserDistFolder = join(import.meta.dirname, '../browser');

const app = express();
const angularApp = new AngularNodeAppEngine();
const accountStore = new SmdAccountVaultStore();

app.use('/api', express.json({limit: '25mb'}));

app.use(
  '/api',
  (err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err && typeof err === 'object' && 'status' in err) {
      res.status(400).json({error: 'Malformed JSON request payload.'});
      return;
    }
    next(err);
  },
);

function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps =
    req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${SMD_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${60 * 60 * 24 * 7}`,
  ];
  if (isHttps) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const isHttps =
    req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${SMD_SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isHttps) {
    parts.push('Secure');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function requireAuth(req: Request, res: Response) {
  const session = accountStore.authenticateRequest(
    req.headers['authorization'],
    req.headers['cookie'],
  );
  if (!session) {
    res.status(401).json({error: 'Authentication required. Please sign in.'});
    return null;
  }
  return session;
}

app.post('/api/auth/register', (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = typeof body['email'] === 'string' ? body['email'] : '';
    const displayName =
      typeof body['displayName'] === 'string' ? body['displayName'] : '';
    const password =
      typeof body['password'] === 'string' ? body['password'] : '';

    const result = accountStore.registerAccount({
      email,
      displayName,
      password,
    });
    setSessionCookie(req, res, result.token);
    res.status(201).json(result);
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Unable to create account.';
    const status = msg.includes('already exists') ? 409 : 400;
    res.status(status).json({error: msg});
  }
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const email = typeof body['email'] === 'string' ? body['email'] : '';
    const password =
      typeof body['password'] === 'string' ? body['password'] : '';

    const result = accountStore.loginAccount({email, password});
    setSessionCookie(req, res, result.token);
    res.status(200).json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Sign in failed.';
    res.status(401).json({error: msg});
  }
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  clearSessionCookie(req, res);
  res.status(200).json({loggedOut: true});
});

app.get('/api/auth/me', (req: Request, res: Response) => {
  const session = accountStore.authenticateRequest(
    req.headers['authorization'],
    req.headers['cookie'],
  );
  if (!session) {
    res.status(200).json({authenticated: false, user: null});
    return;
  }
  const user = accountStore.getProfile(session.uid);
  if (!user) {
    res.status(200).json({authenticated: false, user: null});
    return;
  }
  res.status(200).json({authenticated: true, user});
});

app.get('/api/account/vault', (req: Request, res: Response) => {
  const session = requireAuth(req, res);
  if (!session) return;
  try {
    const vault = accountStore.getAccountVault(session.uid);
    res.status(200).json(vault);
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Failed to load account disks.';
    res.status(404).json({error: msg});
  }
});

app.put('/api/account/vault', (req: Request, res: Response) => {
  const session = requireAuth(req, res);
  if (!session) return;
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!Array.isArray(body['disks']) || !Array.isArray(body['laserKeys'])) {
      res.status(400).json({error: 'Invalid account vault payload.'});
      return;
    }
    const result = accountStore.saveAccountVault(
      session.uid,
      body['disks'],
      body['laserKeys'],
    );
    res.status(200).json(result);
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Failed to save account disks.';
    res.status(400).json({error: msg});
  }
});

app.delete('/api/account/disks/:diskId', (req: Request, res: Response) => {
  const session = requireAuth(req, res);
  if (!session) return;
  const rawId = req.params['diskId'];
  const diskId = typeof rawId === 'string' ? rawId : '';
  if (!diskId || diskId.length > 128) {
    res.status(400).json({error: 'Invalid disk ID.'});
    return;
  }
  try {
    const deleted = accountStore.deleteAccountDisk(session.uid, diskId);
    res.status(200).json({deleted});
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Failed to delete account disk.';
    res.status(400).json({error: msg});
  }
});

app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({error: 'API endpoint not found.'});
});

/**
 * Serve static files from /browser
 */
app.use(
  express.static(browserDistFolder, {
    maxAge: '1y',
    index: false,
    redirect: false,
  }),
);

/**
 * Handle all other requests by rendering the Angular application.
 */
app.use((req, res, next) => {
  angularApp
    .handle(req)
    .then((response) =>
      response ? writeResponseToNodeResponse(response, res) : next(),
    )
    .catch(next);
});

/**
 * Start the server if this module is the main entry point, or it is ran via PM2.
 * The server listens on the port defined by the `PORT` environment variable, or defaults to 4000.
 */
if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const port = process.env['PORT'] || 4000;
  app.listen(port, (error) => {
    if (error) {
      throw error;
    }

    console.log(`Node Express server listening on http://localhost:${port}`);
  });
}

/**
 * Request handler used by the Angular CLI (for dev-server and during build) or Firebase Cloud Functions.
 */
export const reqHandler = createNodeRequestHandler(app);
