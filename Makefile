.DEFAULT_GOAL := help
.PHONY: help test check apply-plan apply verify-apply update-plan update changes-plan enable-changes

help:
	@echo "check         Test bookmarks, installer and mod loading in isolation"
	@echo "apply-plan    Preview missing links as apply-plan/v1 JSON"
	@echo "apply         Link missing mods and layout; never overwrite"
	@echo "verify-apply  Verify runtime files without changing Herdr"
	@echo "update-plan   List files that differ in standalone mod copies"
	@echo "update        Refresh standalone mod copies, backing up replaced files"
	@echo "changes-plan  Preview opting an existing inbox-trial copy into Workspace Changes"
	@echo "enable-changes  Back up and opt in a matching standalone layout"

test:
	@node --test tests/*.test.mjs
	@python3 -B -m unittest discover -s tests

check: test
	@python3 -B scripts/install.py check

apply-plan apply verify-apply update-plan update changes-plan enable-changes:
	@python3 -B scripts/install.py $@
