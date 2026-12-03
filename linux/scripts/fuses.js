// Depois de empacotar: trava opções do Electron no próprio .exe (endurecimento de segurança).
// - Cookies das abas do jogo gravados cifrados pelo Windows (DPAPI), como o Chrome faz.
// - O .exe não pode ser usado como "node" nem receber depurador/NODE_OPTIONS de fora.
const path = require('path');
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

exports.default = async function afterPack(ctx) {
  const name = ctx.electronPlatformName === 'linux'
    ? ctx.packager.appInfo.name
    : ctx.packager.appInfo.productFilename + (ctx.electronPlatformName === 'win32' ? '.exe' : '');
  const executable = ctx.electronPlatformName === 'darwin'
    ? path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`, 'Contents', 'MacOS', ctx.packager.appInfo.productFilename)
    : path.join(ctx.appOutDir, name);
  await flipFuses(executable, {
    version: FuseVersion.V1,
    resetAdHocDarwinSignature: ctx.electronPlatformName === 'darwin',
    [FuseV1Options.EnableCookieEncryption]: true,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false
  });
};
