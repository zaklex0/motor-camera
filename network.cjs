const os = require("node:os");
function getNetworks() {
  return Object.entries(os.networkInterfaces()).flatMap(([name, entries]) =>
    entries.filter(item => item.family === "IPv4" && !item.internal && !item.address.startsWith("169.254."))
      .map(item => ({ name, address: item.address, cidr: item.cidr, netmask: item.netmask,
        virtual: /tun|tap|vpn|virtual|vethernet|wsl|docker|loopback/i.test(name) })))
    .sort((a, b) => Number(a.virtual) - Number(b.virtual));
}
function networkInfo(address) {
  const entry = getNetworks().find(item => item.address === address);
  if (!entry) return { cidr: address + "/32" };
  const mask = entry.netmask.split(".").map(Number);
  const subnet = address.split(".").map((part, i) => Number(part) & mask[i]).join(".");
  return { ...entry, cidr: subnet + "/" + entry.cidr.split("/")[1] };
}
module.exports = { getNetworks, networkInfo };
