// Reusable native choice dispatch view for tasks and messages: renders agent-proposed choices as
// selectable radio cards with per-choice recommended skills, an editable skill composer, optional
// note, same-machine target menu, and an explicit Send button.
// As web/src/components/choice-list/index.tsx.

import IsbellKit
import SwiftUI

struct ChoiceListView: View {
    let choices: [Choice]
    /// Single fallback action shown when `choices` is empty (e.g. "Work on this task").
    var fallbackLabel: LocalizedStringKey? = nil
    let targets: [TargetCandidate]
    let selectedTargetKey: String?
    let onSelectTarget: (String) -> Void
    /// Called with the picked choice (or nil for the fallback action), optional note, and selected skills.
    let onPick: (Choice?, String, [String]) -> Void
    /// When set, locks this batch as dispatched until refreshed or reset.
    var picked: PickedChoice? = nil
    var onResetPicked: (() -> Void)? = nil
    let sending: Bool
    var error: String? = nil
    var compact = false
    var showNote = false
    var availableSkills: [SkillEntry] = []
    var skillsReady = false

    @State private var selectedChoiceKey: String?
    @State private var edits: [String: [String]] = [:]
    @State private var note = ""

    private var activeTarget: TargetCandidate? {
        targets.first { $0.key == selectedTargetKey } ?? targets.first
    }

    private func keyOf(_ choice: Choice) -> String {
        "\(choice.label)\0\(choice.prompt ?? "")"
    }

    var body: some View {
        if !choices.isEmpty || fallbackLabel != nil {
            Group {
                if let picked {
                    lockedBanner(picked)
                } else {
                    composer
                }
            }
            .onChange(of: picked != nil) { _, locked in
                if locked { note = "" }
            }
        }
    }

    private func lockedBanner(_ picked: PickedChoice) -> some View {
        HStack(spacing: 8) {
            Image(systemName: "checkmark.circle.fill")
                .font(compact ? .caption : .subheadline)
                .foregroundStyle(Palette.ok)
            Text("Sent \(picked.choiceLabel) to \(picked.targetLabel)")
                .font(compact ? .caption : .footnote)
                .foregroundStyle(.secondary)
                .frame(maxWidth: .infinity, alignment: .leading)
            if let onResetPicked {
                Button("Choose again", action: onResetPicked)
                    .font(compact ? .caption.weight(.medium) : .footnote.weight(.medium))
                    .buttonStyle(.borderless)
            }
        }
        .padding(.horizontal, compact ? 10 : 12)
        .padding(.vertical, compact ? 8 : 10)
        .background(Palette.raised2.opacity(0.7), in: .rect(cornerRadius: 10))
        .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.line, lineWidth: 0.5) }
    }

    private var composer: some View {
        let activeChoice = choices.first { keyOf($0) == selectedChoiceKey } ?? choices.first
        let editKey = activeChoice.map(keyOf) ?? "__fallback__"
        let availableSet = Set(availableSkills.map(\.name))
        let parsedActive = extractChoicePromptSkills(activeChoice?.prompt)
        let resolved = resolveChoiceSkills(recommended: parsedActive.skills, available: availableSkills, ready: skillsReady)
        let hasEdit = edits[editKey] != nil
        let activeSkills = (hasEdit ? (edits[editKey] ?? []) : resolved.valid).filter { availableSet.contains($0) }
        // While skills are still loading (or unsupported on an older gateway), preserve recommended
        // skills on send so stripping the trailing directive never silently drops them.
        let dispatchSkills = (!skillsReady && !hasEdit)
            ? parsedActive.skills.filter { $0.lowercased() != systemSkill }
            : activeSkills
        let isModified = hasEdit && activeSkills != resolved.valid
        let showSkillsSection = !availableSkills.isEmpty || !resolved.missing.isEmpty
        let disabled = sending || activeTarget == nil

        return VStack(alignment: .leading, spacing: compact ? 8 : 10) {
            if !choices.isEmpty {
                VStack(spacing: compact ? 6 : 8) {
                    ForEach(Array(choices.enumerated()), id: \.offset) { _, choice in
                        let cKey = keyOf(choice)
                        let selected = activeChoice.map { keyOf($0) == cKey } ?? false
                        choiceCard(choice, selected: selected, cKey: cKey)
                    }
                }
            }

            if showSkillsSection {
                skillsSection(
                    editKey: editKey,
                    activeSkills: activeSkills,
                    resolved: resolved,
                    isModified: isModified)
            }

            if showNote {
                TextField("Add a note (optional)", text: $note, axis: .vertical)
                    .lineLimit(1...3)
                    .font(.subheadline)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
                    .background(Palette.bg, in: .rect(cornerRadius: 9))
                    .overlay { RoundedRectangle(cornerRadius: 9).strokeBorder(Palette.line, lineWidth: 0.75) }
                    .disabled(sending)
            }

            footer(activeChoice: activeChoice, dispatchSkills: dispatchSkills, disabled: disabled)

            if let error {
                Text(verbatim: error)
                    .font(.caption)
                    .foregroundStyle(Palette.danger)
            }
        }
    }

    private func choiceCard(_ choice: Choice, selected: Bool, cKey: String) -> some View {
        let parsed = extractChoicePromptSkills(choice.prompt)
        let preview = resolveChoiceSkills(recommended: parsed.skills, available: availableSkills, ready: skillsReady)
        return Button {
            guard !sending else { return }
            selectedChoiceKey = cKey
        } label: {
            HStack(alignment: .top, spacing: 9) {
                Image(systemName: selected ? "largecircle.fill.circle" : "circle")
                    .font(.system(size: compact ? 15 : 17))
                    .foregroundStyle(selected ? Palette.accent : .secondary)
                    .padding(.top, 1)
                VStack(alignment: .leading, spacing: 3) {
                    Text(verbatim: choice.label)
                        .font((compact ? Font.footnote : Font.subheadline).weight(.semibold))
                        .foregroundStyle(.primary)
                        .multilineTextAlignment(.leading)
                    if let body = parsed.body {
                        Text(verbatim: body)
                            .font(compact ? .caption2 : .caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(compact ? 2 : 3)
                            .multilineTextAlignment(.leading)
                    }
                    if !selected, (!preview.valid.isEmpty || !preview.missing.isEmpty) {
                        FlowLayout(spacing: 4, rowSpacing: 4) {
                            ForEach(preview.valid, id: \.self) { name in
                                HStack(spacing: 3) {
                                    Image(systemName: "sparkles").font(.system(size: 8.5))
                                    Text(verbatim: name).font(.caption2.monospaced())
                                }
                                .foregroundStyle(Palette.accent)
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(Palette.accentSoft, in: .capsule)
                            }
                            ForEach(preview.missing, id: \.self) { name in
                                Text(verbatim: name)
                                    .font(.caption2.monospaced())
                                    .strikethrough()
                                    .foregroundStyle(Palette.danger)
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(Palette.danger.opacity(0.12), in: .capsule)
                            }
                        }
                        .padding(.top, 2)
                    }
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, compact ? 10 : 12)
            .padding(.vertical, compact ? 8 : 10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(selected ? Palette.accentSoft.opacity(0.5) : Palette.bg, in: .rect(cornerRadius: 10))
            .overlay {
                RoundedRectangle(cornerRadius: 10)
                    .strokeBorder(selected ? Palette.accent : Palette.line, lineWidth: selected ? 1.25 : 0.75)
            }
            .contentShape(.rect(cornerRadius: 10))
        }
        .buttonStyle(.borderless)
        .disabled(sending)
    }

    private func skillsSection(
        editKey: String,
        activeSkills: [String],
        resolved: ResolvedChoiceSkills,
        isModified: Bool
    ) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                Text("Skills")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                Spacer(minLength: 4)
                if isModified {
                    Button("Restore") {
                        edits.removeValue(forKey: editKey)
                    }
                    .font(.caption.weight(.medium))
                    .buttonStyle(.borderless)
                    .disabled(sending)
                }
            }
            if !availableSkills.isEmpty {
                SkillPicker(
                    skills: availableSkills,
                    selected: activeSkills,
                    recommended: resolved.valid,
                    onChange: { edits[editKey] = $0 },
                    disabled: sending,
                    compact: compact)
            }
            if !resolved.missing.isEmpty {
                FlowLayout(spacing: 4, rowSpacing: 4) {
                    ForEach(resolved.missing, id: \.self) { name in
                        Text(verbatim: name)
                            .font(.caption2.monospaced())
                            .strikethrough()
                            .foregroundStyle(Palette.danger)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 3)
                            .background(Palette.danger.opacity(0.12), in: .capsule)
                    }
                }
                let joined = resolved.missing.joined(separator: ", ")
                Text("Not installed on this machine: \(joined)")
                    .font(.caption2)
                    .foregroundStyle(Palette.danger)
            }
        }
    }

    @ViewBuilder
    private func footer(activeChoice: Choice?, dispatchSkills: [String], disabled: Bool) -> some View {
        if compact {
            HStack(spacing: 8) {
                targetControl
                Spacer(minLength: 4)
                sendButton(activeChoice: activeChoice, dispatchSkills: dispatchSkills, disabled: disabled, fullWidth: false)
            }
        } else {
            VStack(alignment: .leading, spacing: 8) {
                targetControl
                sendButton(activeChoice: activeChoice, dispatchSkills: dispatchSkills, disabled: disabled, fullWidth: true)
            }
        }
    }

    @ViewBuilder
    private var targetControl: some View {
        if let target = activeTarget {
            if targets.count > 1 {
                Menu {
                    ForEach(targets) { candidate in
                        Button {
                            onSelectTarget(candidate.key)
                        } label: {
                            let label = candidate.isLead
                                ? "\(candidate.label) · \(String(localized: "Lead"))"
                                : candidate.label
                            if candidate.key == target.key {
                                Label(label, systemImage: "checkmark")
                            } else {
                                Text(verbatim: label)
                            }
                        }
                    }
                } label: {
                    HStack(spacing: 5) {
                        Text("Send to").foregroundStyle(.secondary)
                        StatusDot(status: target.placed.session.status)
                        Text(verbatim: target.label).fontWeight(.medium).lineLimit(1)
                        Image(systemName: "chevron.up.chevron.down")
                            .font(.system(size: 9, weight: .semibold))
                            .foregroundStyle(.secondary)
                    }
                    .font(.caption)
                    .foregroundStyle(.primary)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 5)
                    .background(Palette.raised2, in: .capsule)
                }
                .disabled(sending)
            } else {
                HStack(spacing: 5) {
                    Text("Send to").foregroundStyle(.secondary)
                    StatusDot(status: target.placed.session.status)
                    Text(verbatim: target.label).fontWeight(.medium).lineLimit(1)
                }
                .font(.caption)
                .foregroundStyle(.primary)
            }
        } else {
            Text("No running agent")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
    }

    private func sendButton(activeChoice: Choice?, dispatchSkills: [String], disabled: Bool, fullWidth: Bool) -> some View {
        Button {
            guard !disabled else { return }
            onPick(activeChoice, note, dispatchSkills)
        } label: {
            Group {
                if sending {
                    Text("Sending…")
                } else if let target = activeTarget {
                    if let fallbackLabel, activeChoice == nil {
                        Text(fallbackLabel)
                    } else if fullWidth {
                        Text("Send to \(target.label)")
                    } else {
                        Text("Send")
                    }
                } else {
                    Text("Send")
                }
            }
            .font((compact ? Font.caption : Font.subheadline).weight(.semibold))
            .lineLimit(1)
            .frame(maxWidth: fullWidth ? .infinity : nil, minHeight: compact ? 22 : 30)
        }
        .buttonStyle(.borderedProminent)
        .controlSize(compact ? .small : .regular)
        .disabled(disabled)
    }
}
