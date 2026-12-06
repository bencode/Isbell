// Native iOS skill picker: renders selected skills as removable chips alongside a `+ Skill` button
// that opens a searchable bottom sheet grouped by project-first then global skills.
// As web/src/components/skill-picker/index.tsx.

import IsbellKit
import SwiftUI

/// Horizontal wrapping layout for skill chips and action triggers.
struct FlowLayout: Layout {
    var spacing: CGFloat = 6
    var rowSpacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxWidth = proposal.width ?? .infinity
        var x: CGFloat = 0
        var y: CGFloat = 0
        var rowHeight: CGFloat = 0
        var usedWidth: CGFloat = 0

        for subview in subviews {
            let size = subview.sizeThatFits(ProposedViewSize(width: maxWidth, height: nil))
            if x > 0, x + spacing + size.width > maxWidth {
                x = 0
                y += rowHeight + rowSpacing
                rowHeight = 0
            }
            if x > 0 { x += spacing }
            x += size.width
            rowHeight = max(rowHeight, size.height)
            usedWidth = max(usedWidth, x)
        }
        return CGSize(width: maxWidth.isFinite ? maxWidth : usedWidth, height: y + rowHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX
        var y = bounds.minY
        var rowHeight: CGFloat = 0

        for subview in subviews {
            let size = subview.sizeThatFits(ProposedViewSize(width: bounds.width, height: nil))
            if x > bounds.minX, x + spacing + size.width > bounds.maxX {
                x = bounds.minX
                y += rowHeight + rowSpacing
                rowHeight = 0
            }
            if x > bounds.minX { x += spacing }
            subview.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
            x += size.width
            rowHeight = max(rowHeight, size.height)
        }
    }
}

struct SkillPicker: View {
    let skills: [SkillEntry]
    let selected: [String]
    var recommended: [String] = []
    let onChange: ([String]) -> Void
    var disabled = false
    var compact = false

    @State private var open = false

    var body: some View {
        let byName = Set(skills.map(\.name))
        let active = selected.filter { byName.contains($0) }
        let recSet = Set(recommended)
        if !skills.isEmpty {
            FlowLayout(spacing: 6, rowSpacing: 6) {
                ForEach(active, id: \.self) { name in
                    chip(name: name, recommended: recSet.contains(name), active: active)
                }
                Button {
                    open = true
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: "plus")
                            .font(.system(size: compact ? 10 : 11, weight: .semibold))
                        Text("Skill")
                    }
                    .font(compact ? .caption2.weight(.medium) : .caption.weight(.medium))
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, compact ? 8 : 10)
                    .padding(.vertical, compact ? 4 : 6)
                    .background(Palette.bg, in: .capsule)
                    .overlay { Capsule().strokeBorder(Palette.line, style: StrokeStyle(lineWidth: 1, dash: [3, 2])) }
                }
                .buttonStyle(.borderless)
                .disabled(disabled)
            }
            .sheet(isPresented: $open) {
                SkillPickerSheet(
                    skills: skills,
                    selected: active,
                    recommended: recSet,
                    disabled: disabled,
                    onChange: onChange)
            }
        }
    }

    private func chip(name: String, recommended: Bool, active: [String]) -> some View {
        HStack(spacing: 4) {
            Image(systemName: "sparkles")
                .font(.system(size: compact ? 9 : 10))
            Text(verbatim: name)
                .font((compact ? Font.caption2 : Font.caption).monospaced().weight(.medium))
                .lineLimit(1)
            if recommended {
                Text("Suggested")
                    .font(.system(size: 9.5, weight: .semibold))
                    .padding(.horizontal, 4)
                    .padding(.vertical, 1)
                    .background(Palette.accent.opacity(0.16), in: .rect(cornerRadius: 4))
            }
            Button {
                onChange(active.filter { $0 != name })
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: compact ? 9 : 10, weight: .bold))
                    .padding(2)
            }
            .buttonStyle(.borderless)
            .disabled(disabled)
            .accessibilityLabel(Text("Remove \(name)"))
        }
        .foregroundStyle(Palette.accent)
        .padding(.horizontal, compact ? 8 : 10)
        .padding(.vertical, compact ? 4 : 6)
        .background(Palette.accentSoft, in: .capsule)
        .overlay { Capsule().strokeBorder(Palette.accent.opacity(0.35), lineWidth: 0.75) }
    }
}

private struct SkillPickerSheet: View {
    @Environment(\.dismiss) private var dismiss
    let skills: [SkillEntry]
    let selected: [String]
    let recommended: Set<String>
    let disabled: Bool
    let onChange: ([String]) -> Void

    @State private var query = ""

    var body: some View {
        let filtered = filterSkills(skills, query: query)
        let projectSkills = filtered.filter { $0.scope == .project }
        let globalSkills = filtered.filter { $0.scope == .global }
        NavigationStack {
            List {
                Group {
                    if !projectSkills.isEmpty {
                        Section("Project · \(projectSkills.count)") {
                            ForEach(projectSkills) { row($0) }
                        }
                    }
                    if !globalSkills.isEmpty {
                        Section("Global · \(globalSkills.count)") {
                            ForEach(globalSkills) { row($0) }
                        }
                    }
                }
                .listRowBackground(Palette.raised)
            }
            .paletteList()
            .overlay {
                if filtered.isEmpty {
                    ContentUnavailableView("No matching skills", systemImage: "magnifyingglass")
                }
            }
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search skills")
            .navigationTitle("Skills")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    private func row(_ skill: SkillEntry) -> some View {
        let checked = selected.contains(skill.name)
        let isRec = recommended.contains(skill.name)
        return Button {
            guard !disabled else { return }
            let next = checked ? selected.filter { $0 != skill.name } : selected + [skill.name]
            onChange(next)
        } label: {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: checked ? "checkmark.square.fill" : "square")
                    .font(.body)
                    .foregroundStyle(checked ? Palette.accent : .secondary)
                    .padding(.top, 1)
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text(verbatim: skill.name)
                            .font(.subheadline.monospaced().weight(.semibold))
                            .foregroundStyle(.primary)
                            .lineLimit(1)
                        if skill.scope == .project {
                            badge(String(localized: "Project"), tint: Palette.accent, bg: Palette.accentSoft)
                        }
                        if isRec {
                            badge(String(localized: "Suggested"), tint: Palette.accent, bg: Palette.accent.opacity(0.15))
                        }
                        if let version = skill.version {
                            Text(verbatim: "v\(version)")
                                .font(.caption2.monospaced())
                                .foregroundStyle(.tertiary)
                        }
                    }
                    if !skill.description.isEmpty {
                        Text(verbatim: skill.description)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(2)
                    }
                }
                Spacer(minLength: 0)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .disabled(disabled)
    }

    private func badge(_ text: String, tint: Color, bg: Color) -> some View {
        Text(verbatim: text)
            .font(.system(size: 10, weight: .semibold))
            .foregroundStyle(tint)
            .padding(.horizontal, 5)
            .padding(.vertical, 1.5)
            .background(bg, in: .rect(cornerRadius: 4))
    }
}
