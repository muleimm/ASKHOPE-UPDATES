const proxyNetwork = /\b(?:cloudflare warp|mullvad|nordvpn|proton vpn|surfshark|expressvpn|packet exchange|m247|datacamp limited|choopa|vultr|digitalocean|ovh)\b/i;

function ipv4Number(ip) {
 if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip)) return null;
 const octets = ip.split('.').map(Number);
 if (octets.some(octet => octet > 255)) return null;
 return octets.reduce((number, octet) => number * 256 + octet, 0);
}

function isListedVpn(ip) {
 const address = ipv4Number(ip);
 if (address === null) return false;
 let low = 0;
 let high = vpnRanges.length - 1;
 while (low <= high) {
  const middle = Math.floor((low + high) / 2);
  const [start, end] = vpnRanges[middle];
  if (address < start) high = middle - 1;
  else if (address > end) low = middle + 1;
  else return true;
 }
 return false;
}

export default {
 fetch(request, env) {
  const {asn, asOrganization, country} = request.cf ?? {};
  if (country === 'KE') {
   console.log({event: 'traffic_country_blocked', country, asn});
   return new Response(request.method === 'HEAD' ? null : 'This site is unavailable in your region.', {
    status: 403,
    headers: {'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8'},
   });
  }

  const ip = request.headers.get('CF-Connecting-IP') ?? '';
  const signal = country === 'T1' ? 'tor' : isListedVpn(ip) ? 'vpn_network' :
   proxyNetwork.test(asOrganization ?? '') ? 'hosting_or_relay_network' : null;
  if (signal) console.log({event: 'traffic_proxy_or_vpn_suspected', signal, country, asn});

  return env.ASSETS.fetch(request);
 },
};
