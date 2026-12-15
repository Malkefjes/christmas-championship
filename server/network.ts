import os from 'node:os';

/**
 * Picks the best local Wi-Fi/LAN IPv4 address for phones on the same network.
 * Prioritizes Wi-Fi / Ethernet 192.168.x.x / 10.x.x.x over virtual adapters (WSL, vEthernet, VirtualBox).
 */
export function getLocalLanIp(): string {
  const interfaces = os.networkInterfaces();
  const candidates: Array<{ address: string; score: number; name: string }> = [];

  for (const [name, list] of Object.entries(interfaces)) {
    if (!list) continue;
    const lowerName = name.toLowerCase();
    const isVirtual =
      lowerName.includes('vethernet') ||
      lowerName.includes('wsl') ||
      lowerName.includes('docker') ||
      lowerName.includes('virtual') ||
      lowerName.includes('vmware') ||
      lowerName.includes('vbox') ||
      lowerName.includes('tailscale') ||
      lowerName.includes('loopback');

    for (const iface of list) {
      if (iface.family !== 'IPv4' || iface.internal) continue;
      let score = 0;
      if (!isVirtual) score += 50;
      if (lowerName.includes('wi-fi') || lowerName.includes('wifi') || lowerName.includes('wlan')) {
        score += 30;
      } else if (lowerName.includes('ethernet') || lowerName.includes('en0')) {
        score += 20;
      }
      if (iface.address.startsWith('192.168.')) score += 25;
      else if (iface.address.startsWith('10.')) score += 15;
      else if (iface.address.startsWith('172.')) score += 10;

      candidates.push({ address: iface.address, score, name });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.address ?? 'localhost';
}
