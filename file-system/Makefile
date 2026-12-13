all: build
	node -r .

build:
	npx tsc
	npx tsc-alias
	rsync -avh --delete ./disk/ ./dist/disk/

watch:
	npx tsc -w & \
	npx nodemon --watch dist/**/* --exec 'npx tsc-alias' & \
	wait

zip:
	git archive --format=zip --output ./fs.zip HEAD
	mv fs.zip ~/Downloads

test:
	npm run test
