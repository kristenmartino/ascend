#!/bin/sh
# Run from an isolated checkout with installed locked dependencies.
set -eu
root="$PWD"
target="$(mktemp -d "${TMPDIR:-/tmp}/ascend-router.XXXXXX")"
mkdir "$target/app"
git ls-files -z | tar -cf - --null -T - | tar -xf - -C "$target/app"
cd "$target/app"
mv pages/sample.tsx routing/Sample.tsx
cat > pages/sample.tsx <<'TSX'
import Sample from '../routing/Sample'
import {models} from '../routing/fixture'
import {ModelContext} from '../routing/ModelContext'
export default function Page(){
  return <ModelContext.Provider value={models}><Sample/></ModelContext.Provider>
}
TSX
ln -s "$root/node_modules" node_modules
echo "export {default} from '../routing/fixture'" > pages/index.tsx
echo "$target/app"
NEXT_PUBLIC_SUPABASE_URL=https://ascend-test.invalid NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=fixture NEXT_TELEMETRY_DISABLED=1 npm run build
ASCEND_REVIEW_TEST=1 ASCEND_TEST_ROUTING=1 node --test review-browser.test.mjs
ASCEND_TEST_ROUTING=1 node quality/browser.mjs
