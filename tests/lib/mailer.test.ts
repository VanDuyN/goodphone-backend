import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import { createSmtpMailer } from '../../src/lib/mailer.js';

/** Takes one mail the way an SMTP server does and keeps what the client said. */
async function startMailServer() {
  const received: string[] = [];
  const server = createServer((socket) => {
    let inMessage = false;
    socket.write('220 test\r\n');
    socket.on('data', (data) => {
      const text = data.toString();
      received.push(text);
      if (inMessage) {
        if (!received.join('').endsWith('\r\n.\r\n')) return;
        inMessage = false;
        socket.write('250 taken\r\n');
      } else if (text.startsWith('DATA')) {
        inMessage = true;
        socket.write('354 go on\r\n');
      } else {
        socket.write('250 ok\r\n');
      }
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  return { server, received, url: `smtp://127.0.0.1:${port}` };
}

it('hands a mail with Vietnamese text to the mail server', async () => {
  const { server, received, url } = await startMailServer();
  const send = createSmtpMailer(url, 'Good Phone <shop@example.com>');
  await send({ to: 'an@example.com', subject: 'Mã', text: 'Mật khẩu 12345678' });
  server.close();

  const conversation = received.join('');
  expect(conversation).toContain('MAIL FROM:<shop@example.com>');
  expect(conversation).toContain('RCPT TO:<an@example.com>');
  expect(conversation).toContain('From: Good Phone <shop@example.com>');
  expect(conversation).toContain('12345678');
});

it('rejects when there is no mail server', async () => {
  const { server, url } = await startMailServer();
  server.close();
  await once(server, 'close');
  const send = createSmtpMailer(url, 'shop@example.com');
  await expect(send({ to: 'an@example.com', subject: '', text: '' })).rejects.toThrow();
});
