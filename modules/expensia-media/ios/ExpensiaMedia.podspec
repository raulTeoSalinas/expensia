Pod::Spec.new do |s|
  s.name           = 'ExpensiaMedia'
  s.version        = '1.0.0'
  s.summary        = 'On-device dictation for the chat, and the downscale and checks for what it attaches'
  s.author         = ''
  s.homepage       = 'https://github.com/raulTeoSalinas/expensia'
  s.license        = { :type => 'MIT' }
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Speech', 'AVFoundation', 'PDFKit', 'UIKit'

  s.source_files = '**/*.swift'
end
