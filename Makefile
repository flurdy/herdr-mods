.DEFAULT_GOAL := help
INSTALL_TARGETS := apply-plan apply verify-apply update-plan update changes-plan enable-changes panels-plan enable-panels spaces-plan enable-spaces usage-plan enable-usage buttons-plan enable-buttons prs-plan enable-prs servers-plan enable-servers wallpaper-plan enable-wallpaper usage-config-plan configure-usage
.PHONY: help test check package-changes workbench-plan migrate-workbench $(INSTALL_TARGETS)

help:
	@echo "check         Test bookmarks, installer and mod loading in isolation"
	@echo "package-changes  Stage Workspace Changes in a fresh .artifacts folder; no upload"
	@echo "apply-plan    Preview missing links as apply-plan/v1 JSON"
	@echo "apply         Link missing mods and layout; never overwrite"
	@echo "verify-apply  Verify runtime files without changing Herdr"
	@echo "update-plan   List files that differ in standalone mod copies"
	@echo "update        Refresh standalone mod copies, backing up replaced files"
	@echo "workbench-plan  Preview migrating the previous layout to Workbench"
	@echo "migrate-workbench  Back up and rename the layout, settings, keys and state with Herdr closed"
	@echo "changes-plan  Preview opting an existing Workbench copy into Workspace Changes"
	@echo "enable-changes  Back up and opt in a matching standalone layout"
	@echo "panels-plan   Preview separate Files, Changes and Beads buttons"
	@echo "enable-panels Back up and upgrade a standalone Workspace Changes layout"
	@echo "spaces-plan   Preview the header-only Spaces minimum"
	@echo "enable-spaces Back up the standalone layout and lower the Spaces minimum"
	@echo "usage-plan    Preview the Usage reminder and right panel tool"
	@echo "enable-usage  Install Usage and back up the standalone layout before enabling it"
	@echo "buttons-plan  Preview the window button switches"
	@echo "enable-buttons  Back up the standalone layout and add the window button switches"
	@echo "servers-plan  Preview the read-only Servers right panel tool"
	@echo "enable-servers  Back up the standalone layout and add Servers"
	@echo "prs-plan      Preview the PRs right panel tool"
	@echo "enable-prs    Install Pull Requests and back up the standalone layout before enabling it"
	@echo "wallpaper-plan  Preview the Wallpaper setting for the terminals"
	@echo "enable-wallpaper  Back up the standalone layout and add or refresh Wallpaper presets"
	@echo "usage-config-plan  Preview local auto-refresh and OpenRouter project selection"
	@echo "configure-usage    Create account-usage.json; no overwrite or key lookup"

test:
	@node --test tests/*.test.mjs
	@python3 -B -m unittest discover -s tests

check: test
	@python3 -B scripts/install.py check

package-changes:
	@python3 -B scripts/package_changes.py

workbench-plan migrate-workbench:
	@python3 -B -m scripts.workbench $@

$(INSTALL_TARGETS):
	@python3 -B scripts/install.py $@
