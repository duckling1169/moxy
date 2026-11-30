import { readlink } from 'node:fs/promises'
import type { Socket } from 'node:net'
import { basename, win32 } from 'node:path'

import { exec, execOk, type Exec } from '../shared/exec.js'

type PeerSocket = Pick<Socket, 'localAddress' | 'localPort' | 'remoteAddress' | 'remotePort'>
export type TailscalePeerLookup = (socket: PeerSocket) => Promise<boolean>

type Connection = {
  source: string
  destination: string
  remotePort: number
  ipv6: boolean
}

const LOOKUP_TIMEOUT_MS = 3000
const WINDOWS_SYSTEM_DIR = win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')

function loopbackAddress(address: string | undefined): string | undefined {
  if (address === '::1') return '[::1]'
  if (address === '127.0.0.1' || address === '::ffff:127.0.0.1') return '127.0.0.1'
}

function peerConnection(socket: PeerSocket): Connection | undefined {
  const remote = loopbackAddress(socket.remoteAddress)
  const local = loopbackAddress(socket.localAddress)
  if (!remote || remote !== local || !socket.remotePort || !socket.localPort) return
  return {
    source: `${remote}:${socket.remotePort}`,
    destination: `${local}:${socket.localPort}`,
    remotePort: socket.remotePort,
    ipv6: remote === '[::1]',
  }
}

function onlyOwner(owners: Iterable<string>, command: string): string {
  const pids = new Set(owners)
  const pid = pids.values().next().value
  if (pids.size !== 1 || !pid || !/^[1-9]\d*$/.test(pid)) {
    throw new Error(`${command} could not determine a unique TCP peer owner. Check process visibility and permissions.`)
  }
  return pid
}

async function windowsPeer({ source, destination, ipv6 }: Connection, run: Exec): Promise<boolean> {
  const rows = await execOk(run, [win32.join(WINDOWS_SYSTEM_DIR, 'netstat.exe'), '-ano', '-p', ipv6 ? 'tcpv6' : 'tcp'], LOOKUP_TIMEOUT_MS)
  const owners = rows
    .split(/\r?\n/)
    .map(row => row.trim().split(/\s+/))
    .filter(
      ([protocol, local, remote, state]) => protocol === 'TCP' && local === source && remote === destination && state === 'ESTABLISHED',
    )
    .map(row => row[4] ?? '')
  const pid = onlyOwner(owners, 'netstat')
  const tasks = await execOk(
    run,
    [win32.join(WINDOWS_SYSTEM_DIR, 'tasklist.exe'), '/fi', `PID eq ${pid}`, '/fo', 'csv', '/nh'],
    LOOKUP_TIMEOUT_MS,
  )
  const image = /^"([^"]+)","(\d+)",/m.exec(tasks)
  if (!image || image[2] !== pid) throw new Error('tasklist could not identify the TCP peer process image.')
  return image[1]?.toLowerCase() === 'tailscaled.exe'
}

async function linuxPeer(connection: Connection, run: Exec): Promise<boolean> {
  const { source, destination, ipv6 } = connection
  const rows = await execOk(
    run,
    ['ss', '-Htnp', ipv6 ? '-6' : '-4', 'state', 'established', 'src', source, 'dst', destination],
    LOOKUP_TIMEOUT_MS,
  )
  const owners = rows
    .trim()
    .split(/\r?\n/)
    .map(row => /\busers:\(\("[^"]*",pid=(\d+),fd=\d+\)\)\s*$/.exec(row)?.[1] ?? '')
  const pid = onlyOwner(owners, 'ss')
  const image = await readlink(`/proc/${pid}/exe`).catch(() => {
    throw new Error('Could not read the TCP peer executable from /proc. Check process visibility and permissions.')
  })
  return basename(image) === 'tailscaled'
}

function lsofOwners(output: string, connection: Connection): Set<string> {
  const endpoint = `n${connection.source}->${connection.destination}`
  const owners = new Set<string>()
  let pid = ''
  for (const line of output.split(/\r?\n/)) {
    if (line.startsWith('p')) pid = line.slice(1)
    if (line === endpoint) owners.add(pid)
  }
  return owners
}

async function macPeer(connection: Connection, run: Exec): Promise<boolean> {
  const rows = await execOk(
    run,
    ['/usr/sbin/lsof', '-nP', '-a', `-iTCP:${connection.remotePort}`, '-sTCP:ESTABLISHED', '-Fpn'],
    LOOKUP_TIMEOUT_MS,
  )
  const pid = onlyOwner(lsofOwners(rows, connection), 'lsof')
  const name = (await execOk(run, ['/bin/ps', '-p', pid, '-o', 'ucomm='], LOOKUP_TIMEOUT_MS)).trim()
  if (!name) throw new Error('ps could not identify the TCP peer process image.')
  // https://tailscale.com/docs/reference/tailscaled
  if (name === 'tailscaled' || name === 'IPNExtension') return true
  const extension = 'io.tailscale.ipn.macsys.network-extension'
  if (name !== extension && name !== extension.slice(0, 16)) return false
  const textFiles = await execOk(run, ['/usr/sbin/lsof', '-nP', '-a', '-p', pid, '-d', 'txt', '-Fn'], LOOKUP_TIMEOUT_MS)
  return textFiles.split(/\r?\n/).some(line => line.startsWith('n/') && basename(line.slice(1)) === extension)
}

export async function isTailscalePeer(socket: PeerSocket, run: Exec = exec, platform = process.platform): Promise<boolean> {
  const connection = peerConnection(socket)
  if (!connection) return false
  switch (platform) {
    case 'win32':
      return windowsPeer(connection, run)
    case 'linux':
      return linuxPeer(connection, run)
    case 'darwin':
      return macPeer(connection, run)
    default:
      throw new Error(`TCP peer owner lookup is unsupported on ${platform}.`)
  }
}
