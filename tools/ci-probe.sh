set -e
mkdir -p probe-out
node tools/probe-nebih.js probe-out/nebih > probe-out/nebih.txt 2>&1 || echo "probe exit $?" >> probe-out/nebih.txt
