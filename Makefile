.DEFAULT_GOAL := help
.PHONY: help test check apply-plan apply verify-apply

help:
	@echo "check         Test bookmarks, installer and mod loading in isolation"
	@echo "apply-plan    Preview missing links as apply-plan/v1 JSON"
	@echo "apply         Link missing mods and layout; never overwrite"
	@echo "verify-apply  Verify runtime files without changing Herdr"

test:
	@node --test tests/*.test.mjs
	@python3 -B -m unittest discover -s tests

check: test
	@python3 -B scripts/install.py check

apply-plan apply verify-apply:
	@python3 -B scripts/install.py $@
