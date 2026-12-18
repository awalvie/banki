dev:
    cd app && npm run dev

build:
    cd app && npm run build

check:
    cd app && npx tsc --noEmit && npm run build
