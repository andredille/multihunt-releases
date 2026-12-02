// Depois de empacotar: trava opções do Electron no próprio .exe (endurecimento de segurança).
// - Cookies das abas do jogo gravados cifrados pelo Windows (DPAPI), como o Chrome faz.
// - O .exe não pode ser usado como "node" nem receber depurador/NODE_OPTIONS de fora.
const path = require('path');
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

exports.default = async function afterPack(ctx) {
  const mac = ctx.electronPlatformName === 'darwin';
  const name = ctx.packager.appInfo.productFilename + (ctx.electronPlatformName === 'win32' ? '.exe' : mac ? '.app' : '');
  await flipFuses(path.join(ctx.appOutDir, name), {
    version: FuseVersion.V1,
    resetAdHocDarwinSignature: mac,
    // no Mac a cifra dos cookies usa o Chaveiro e, sem assinatura da Apple, pediria a senha a cada abertura
    [FuseV1Options.EnableCookieEncryption]: !mac,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false
  });
};
