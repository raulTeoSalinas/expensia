// Adds the files in native/ios-app/ to the app's own target at prebuild: the Shortcuts action
// (an App Intent must live in the app target to run in its process) and its String Catalog.
// The widget target and the files it shares with the app come from @bacons/apple-targets
// (targets/). Nothing here is edited by hand under ios/.
const fs = require('fs')
const path = require('path')
const { IOSConfig, withDangerousMod, withXcodeProject } = require('expo/config-plugins')

const SOURCE_DIR = 'native/ios-app'

const filesIn = (projectRoot) =>
  fs.readdirSync(path.join(projectRoot, SOURCE_DIR)).filter((f) => f.endsWith('.swift') || f.endsWith('.xcstrings'))

function withMainTargetSwift(config) {
  config = withDangerousMod(config, [
    'ios',
    async (c) => {
      const { projectRoot, platformProjectRoot, projectName } = c.modRequest
      for (const file of filesIn(projectRoot)) {
        fs.copyFileSync(path.join(projectRoot, SOURCE_DIR, file), path.join(platformProjectRoot, projectName, file))
      }
      return c
    },
  ])
  return withXcodeProject(config, (c) => {
    const project = c.modResults
    const { projectRoot, projectName } = c.modRequest
    for (const file of filesIn(projectRoot)) {
      const filepath = `${projectName}/${file}`
      if (project.hasFile(filepath)) continue
      if (file.endsWith('.swift')) {
        IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath, groupName: projectName, project })
      } else {
        IOSConfig.XcodeUtils.addResourceFileToGroup({ filepath, groupName: projectName, project, isBuildFile: true })
        // The xcode package doesn't know String Catalogs: without this type Xcode copies the file
        // instead of compiling it into each language's .lproj
        const refs = project.pbxFileReferenceSection()
        for (const key of Object.keys(refs)) {
          const ref = refs[key]
          if (ref && typeof ref === 'object' && String(ref.path).replace(/"/g, '').endsWith(file)) {
            ref.lastKnownFileType = 'text.json.xcstrings'
          }
        }
      }
    }
    return c
  })
}

module.exports = withMainTargetSwift
