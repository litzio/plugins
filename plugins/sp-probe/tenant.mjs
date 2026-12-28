const tenantOf = host => host.split(".")[0].replace(/-(my|admin)$/, "");
export const sameTenant = (a, b) => tenantOf(new URL(a).hostname) === tenantOf(new URL(b).hostname);
