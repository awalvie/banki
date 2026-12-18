# Install app dependencies
install:
    cd app && npm ci

# Run the app in dev mode
dev:
    cd app && npm run dev

# Build the app into app/dist
build:
    cd app && npm run build

# Type-check and build
check:
    cd app && npx tsc --noEmit && npm run build
