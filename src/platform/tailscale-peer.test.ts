import { readlink } from 'node:fs/promises'

import { expect, it, vi } from 'vitest'

import type { Exec } from '../shared/exec.js'
import { isTailscalePeer } from './tailscale-peer.js'

vi.mock('node:fs/promises', () => ({ readlink: vi.fn() }))

const socket = { localAddress: '127.0.0.1', remoteAddress: '127.0.0.1', localPort: 18798, remotePort: 51001 }
const ok = (stdout: string) => ({ stdout, code: 0, stderr: '' })

it.each([
  ['tailscaled.exe', true],
  ['com.docker.backend.exe', false],
])('uses the Windows image %s from the outbound socket owner', async (image, trusted) => {
  const run = vi
    .fn<Exec>()
    .mockResolvedValueOnce(
      ok(
        [
          '  TCP  127.0.0.1:18798  127.0.0.1:51001  ESTABLISHED  101',
          '  TCP  127.0.0.1:51001  127.0.0.1:18797  ESTABLISHED  102',
          '  TCP  127.0.0.1:51001  127.0.0.1:18798  TIME_WAIT    0',
          '  TCP  127.0.0.1:51001  127.0.0.1:18798  ESTABLISHED  103',
        ].join('\r\n'),
      ),
    )
    .mockResolvedValueOnce(ok(`"${image}","103","Services","0","1,024 K"\r\n`))
  expect(await isTailscalePeer(socket, run, 'win32')).toBe(trusted)
  expect(run.mock.calls.map(([, args]) => args)).toEqual([
    ['-ano', '-p', 'tcp'],
    ['/fi', 'PID eq 103', '/fo', 'csv', '/nh'],
  ])
})

it('uses the Linux executable reported by /proc for the ss owner', async () => {
  const run = vi.fn<Exec>().mockResolvedValue(ok('0 0 [::1]:51001 [::1]:18798 users:(("tailscaled",pid=303,fd=8))\n'))
  vi.mocked(readlink).mockResolvedValueOnce('/usr/bin/tailscaled').mockResolvedValueOnce('/usr/bin/other')
  const ipv6Socket = { ...socket, localAddress: '::1', remoteAddress: '::1' }
  expect(await isTailscalePeer(ipv6Socket, run, 'linux')).toBe(true)
  expect(await isTailscalePeer(ipv6Socket, run, 'linux')).toBe(false)
  expect(run.mock.calls[0]?.[1]).toEqual(['-Htnp', '-6', 'state', 'established', 'src', '[::1]:51001', 'dst', '[::1]:18798'])
  expect(readlink).toHaveBeenCalledWith('/proc/303/exe')
})

it('fails closed when Linux does not disclose the owner', async () => {
  const run = vi.fn<Exec>().mockResolvedValue(ok('0 0 127.0.0.1:51001 127.0.0.1:18798\n'))
  await expect(isTailscalePeer(socket, run, 'linux')).rejects.toThrow('ss could not determine a unique TCP peer owner')
})

it.each([
  ['tailscaled', true],
  ['IPNExtension', true],
  ['io.tailscale.ipn', true],
  ['other', false],
])('checks the macOS owner %s', async (name, trusted) => {
  const run = vi
    .fn<Exec>()
    .mockResolvedValueOnce(ok('p101\nf5\nn127.0.0.1:18798->127.0.0.1:51001\np103\nf7\nn127.0.0.1:51001->127.0.0.1:18798\n'))
    .mockResolvedValueOnce(ok(`${name}\n`))
    .mockResolvedValueOnce(ok('p103\nftxt\nn/Library/SystemExtensions/io.tailscale.ipn.macsys.network-extension\n'))
  expect(await isTailscalePeer(socket, run, 'darwin')).toBe(trusted)
  expect(run.mock.calls[1]?.[1]).toEqual(['-p', '103', '-o', 'ucomm='])
})

it('rejects non-loopback peers and explains unsupported lookups', async () => {
  const run = vi.fn<Exec>()
  expect(await isTailscalePeer({ ...socket, remoteAddress: '192.0.2.1' }, run, 'win32')).toBe(false)
  await expect(isTailscalePeer(socket, run, 'freebsd')).rejects.toThrow('unsupported on freebsd')
  expect(run).not.toHaveBeenCalled()
})
