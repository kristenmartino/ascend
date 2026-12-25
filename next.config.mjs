export default {
  serverExternalPackages:['@vercel/sandbox','@sparticuz/chromium','puppeteer-core'],
  outputFileTracingIncludes:{'/api/supervised-status':['./held-page.cjs','./node_modules/@sparticuz/chromium/bin/**/*'],'/api/check-form':['./node_modules/@sparticuz/chromium/bin/**/*'],'/api/apply':['./node_modules/@sparticuz/chromium/bin/**/*']}
}
