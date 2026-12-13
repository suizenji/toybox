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

coverage:
	mkdir "$@"
test: coverage
	node --import tsx --test \
	--experimental-test-coverage \
	--test-coverage-include='kernel/**' \
	--test-reporter=spec --test-reporter-destination=stdout \
	--test-reporter=lcov --test-reporter-destination=coverage/lcov.info \
	'tests/**/*.test.ts'
	genhtml --ignore-errors inconsistent,format,corrupt,empty,mismatch --keep-going \
	coverage/lcov.info --output-directory coverage/html

clean:
	rm -rf coverage

open:
	open coverage/html/index.html
