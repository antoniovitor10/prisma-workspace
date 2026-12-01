// SMTP falso para o E2E: recebe o e-mail que a API de teste envia e guarda o texto em memória.
// Sem dependências, sem TLS e sem reenvio. Só existe dentro do runner (scripts/ci-e2e.sh).
import { createServer, type Server, type Socket } from 'node:net';

export type ReceivedMail = { to: string; body: string };

function decodeBody(raw: string): string {
  const separator = raw.indexOf('\r\n\r\n');
  const headers = raw.slice(0, separator).toLowerCase();
  const content = raw.slice(separator + 4);
  if (headers.includes('content-transfer-encoding: base64'))
    return Buffer.from(content.replace(/\s/g, ''), 'base64').toString('utf8');
  if (headers.includes('content-transfer-encoding: quoted-printable'))
    return Buffer.from(content.replace(/=\r\n/g, '')
      .replace(/=([0-9A-F]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))), 'latin1').toString('utf8');
  return content;
}

function serve(socket: Socket, mails: ReceivedMail[]) {
  let buffer = '';
  let inData = false;
  let to = '';
  socket.setEncoding('latin1');
  socket.on('error', () => socket.destroy());
  socket.write('220 smtp-fake\r\n');
  socket.on('data', chunk => {
    buffer += chunk;
    for (;;) {
      if (inData) {
        const end = buffer.indexOf('\r\n.\r\n');
        if (end < 0) return;
        mails.push({ to, body: decodeBody(buffer.slice(0, end).replace(/\r\n\.\./g, '\r\n.')) });
        buffer = buffer.slice(end + 5);
        inData = false;
        socket.write('250 aceito\r\n');
        continue;
      }
      const lineEnd = buffer.indexOf('\r\n');
      if (lineEnd < 0) return;
      const line = buffer.slice(0, lineEnd);
      buffer = buffer.slice(lineEnd + 2);
      const command = line.slice(0, 4).toUpperCase();
      if (command === 'RCPT') to = /<([^>]+)>/.exec(line)?.[1]?.toLowerCase() ?? '';
      if (command === 'DATA') { inData = true; socket.write('354 envie\r\n'); }
      else if (command === 'QUIT') { socket.end('221 ate logo\r\n'); return; }
      else socket.write('250 ok\r\n');
    }
  });
}

export class SmtpFake {
  private server: Server | null = null;
  private readonly mails: ReceivedMail[] = [];

  async start(port: number) {
    this.server = createServer(socket => serve(socket, this.mails));
    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(port, '0.0.0.0', resolve);
    });
  }

  async stop() {
    await new Promise<void>(resolve => { if (this.server) this.server.close(() => resolve()); else resolve(); });
    this.server = null;
  }

  to(address: string) { return this.mails.filter(mail => mail.to === address.toLowerCase()); }
}
