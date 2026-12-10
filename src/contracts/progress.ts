export function nextFence(fence: string, marker: string) {
  if (!fence) return marker
  return marker.charAt(0) === fence.charAt(0) && marker.length >= fence.length ? '' : fence
}

export function cleanProgress(output: string) {
  let fence = ''
  return output
    .split('\n')
    .filter(line => {
      const marker = line.match(/^\s*(`{3,}|~{3,})/)
      if (marker) {
        fence = nextFence(fence, marker[1] ?? '')
        return true
      }
      return Boolean(fence) || !/^\[\[(?:collapse:\s*[^\]\s][^\]\r\n]*|suggest:[^\]\r\n]*)\]\]\r?$/.test(line)
    })
    .join('\n')
}
