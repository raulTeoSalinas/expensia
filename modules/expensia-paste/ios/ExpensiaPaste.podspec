Pod::Spec.new do |s|
  s.name           = 'ExpensiaPaste'
  s.version        = '1.0.0'
  s.summary        = 'Paste an image into a React Native text input (the Chat IA composer)'
  s.author         = ''
  s.homepage       = 'https://github.com/raulTeoSalinas/expensia'
  s.license        = { :type => 'MIT' }
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.swift'
end
