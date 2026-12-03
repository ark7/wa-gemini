const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

const DEFAULT_SERVER_URL = 'http://127.0.0.1:3001';
const CANDIDATE_PORTS = [3001, 3002, 3003, 3005, 3010, 3100, 4001, 8081];

function parseServerUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    throw new Error('URL server tidak boleh kosong.');
  }

  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;

  let parsed;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error(`Format URL tidak valid: ${trimmed}`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Hanya protokol http:// atau https:// yang didukung.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    throw new Error('Hostname URL server tidak valid.');
  }

  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  const defaultPort = parsed.protocol === 'https:' ? 443 : 80;
  const rawAuthorityMatch = withScheme.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/([^/?#]+)/);
  const rawAuthority = rawAuthorityMatch ? rawAuthorityMatch[1] : '';
  const explicitPortMatch = rawAuthority.match(/:(\d+)$/);
  const numericPort = parsed.port
    ? Number(parsed.port)
    : explicitPortMatch
      ? Number(explicitPortMatch[1])
      : isLocal
        ? 3001
        : defaultPort;

  if (!Number.isInteger(numericPort) || numericPort < 1 || numericPort > 65535) {
    throw new Error('Nomor port harus antara 1 hingga 65535.');
  }
  if (isLocal && numericPort < 1024) {
    throw new Error('Port lokal harus antara 1024 hingga 65535.');
  }

  const formattedHost = hostname.includes(':') ? `[${hostname}]` : hostname;
  const includePort =
    Boolean(parsed.port) ||
    isLocal ||
    (parsed.protocol === 'http:' && numericPort !== 80) ||
    (parsed.protocol === 'https:' && numericPort !== 443);

  const originUrl = `${parsed.protocol}//${formattedHost}${includePort ? `:${numericPort}` : ''}`;
  const healthUrl = `${originUrl}/api/health`;

  let fallbackUrl = null;
  if (hostname === 'localhost') {
    fallbackUrl = `${parsed.protocol}//127.0.0.1:${numericPort}`;
  } else if (hostname === '127.0.0.1' || hostname === '::1') {
    fallbackUrl = `${parsed.protocol}//localhost:${numericPort}`;
  }

  return {
    url: originUrl,
    healthUrl,
    fallbackUrl,
    fallbackHealthUrl: fallbackUrl ? `${fallbackUrl}/api/health` : null,
    protocol: parsed.protocol,
    hostname,
    port: numericPort,
    isLocal,
    bindHost: '127.0.0.1',
  };
}

function getDesktopConfigPath(dataDir) {
  return path.join(dataDir, 'desktop-config.json');
}

function loadDesktopConfig(dataDir) {
  const cfgPath = getDesktopConfigPath(dataDir);
  try {
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (parsed && typeof parsed.serverUrl === 'string' && parsed.serverUrl.trim()) {
        const validated = parseServerUrl(parsed.serverUrl);
        return { serverUrl: validated.url };
      }
    }
  } catch {
    // fallback to default URL if config file is missing or corrupt
  }
  return { serverUrl: DEFAULT_SERVER_URL };
}

function saveDesktopConfig(dataDir, config) {
  const validated = parseServerUrl(config?.serverUrl || DEFAULT_SERVER_URL);
  fs.mkdirSync(dataDir, { recursive: true });
  const cfgPath = getDesktopConfigPath(dataDir);
  const next = {
    serverUrl: validated.url,
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(cfgPath, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function checkHealthUrl(healthUrl, timeoutMs = 1500) {
  return new Promise((resolve) => {
    let settled = false;
    let req = null;
    let hardTimer = null;
    const done = (val) => {
      if (!settled) {
        settled = true;
        if (hardTimer) clearTimeout(hardTimer);
        resolve(val);
      }
    };

    hardTimer = setTimeout(() => {
      if (req) {
        try {
          req.destroy();
        } catch {
          // ignore
        }
      }
      done(false);
    }, timeoutMs);

    try {
      req = http.get(
        healthUrl,
        { timeout: timeoutMs, agent: false, headers: { Connection: 'close' } },
        (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            done(false);
            return;
          }
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            if (body.length < 2048) body += chunk;
          });
          res.on('end', () => {
            try {
              const data = JSON.parse(body);
              done(Boolean(data && data.ok === true));
            } catch {
              done(true);
            }
          });
        },
      );
      req.on('error', () => done(false));
      req.on('timeout', () => {
        req.destroy();
        done(false);
      });
    } catch {
      done(false);
    }
  });
}

function probePortStatus(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const tester = net.createServer();
    let settled = false;
    const finish = (status) => {
      if (!settled) {
        settled = true;
        resolve(status);
      }
    };

    tester.once('error', async () => {
      const alive = await checkHealthUrl(`http://${host}:${port}/api/health`, 1200);
      finish(alive ? 'wa-gemini' : 'occupied');
    });

    tester.once('listening', () => {
      tester.close(() => finish('free'));
    });

    try {
      tester.listen({ host, port, exclusive: true });
    } catch {
      finish('occupied');
    }
  });
}

async function scanRecommendedUrls(ports = CANDIDATE_PORTS) {
  const uniquePorts = Array.from(
    new Set(ports.filter((p) => Number.isInteger(p) && p >= 1024 && p <= 65535)),
  );
  const items = await Promise.all(
    uniquePorts.map(async (port) => {
      const status = await probePortStatus(port, '127.0.0.1');
      const label =
        status === 'free'
          ? 'Port Kosong (Direkomendasikan)'
          : status === 'wa-gemini'
            ? 'WA-Gemini Sudah Aktif'
            : 'Dipakai Aplikasi Lain';
      return {
        port,
        url: `http://127.0.0.1:${port}`,
        altUrl: `http://localhost:${port}`,
        status,
        label,
        recommended: status === 'free' || status === 'wa-gemini',
      };
    }),
  );

  const rank = { 'wa-gemini': 0, free: 1, occupied: 2 };
  items.sort((a, b) => rank[a.status] - rank[b.status] || a.port - b.port);
  return items;
}

module.exports = {
  DEFAULT_SERVER_URL,
  CANDIDATE_PORTS,
  parseServerUrl,
  getDesktopConfigPath,
  loadDesktopConfig,
  saveDesktopConfig,
  checkHealthUrl,
  probePortStatus,
  scanRecommendedUrls,
};
